import crypto from 'node:crypto';
import { chmod, type FileHandle, lstat, mkdir, open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';

import type { Server } from '@aegis/database';

import {
  extractZipEntry,
  openZipEntry,
  readZipEntries,
  ZipArchiveInvalidError,
  type ZipEntryInfo,
} from '../archive/zip-reader';
import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';
import { ServiceError } from '../service-error';

import {
  BACKUP_FORMAT_VERSION,
  BACKUP_MANIFEST_NAME,
  type BackupManifest,
  backupManifestSchema,
} from './backup-archive';
import { stagedPath, SWAP_DIR, type SwapItem } from './file-swap';

const MAX_MANIFEST_BYTES = 64 * 1024 * 1024;
const CONFIG_FILES = ['serverDZ.cfg', 'ban.txt', 'whitelist.txt'];
/** Removed when the backup does not hold them. */
const REMOVABLE_FILES = ['ban.txt', 'whitelist.txt'];
const BATTLEYE_CONFIG = /(?:^|\/)battleye\/[^/]*\.cfg$/i;
const RESERVED_DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

export interface RestoreRoot extends SwapItem {
  /** Name in the archive: a config file, a mission folder or the profile folder. */
  name: string;
}

export interface RestorePlan {
  archivePath: string;
  manifest: BackupManifest;
  /** One entry for each file of the manifest. */
  entries: Map<string, ZipEntryInfo>;
  /** What the restore replaces or removes, in swap order. */
  roots: RestoreRoot[];
}

export const damaged = (): ServiceError =>
  new ServiceError(422, 'SERVER_BACKUP_DAMAGED', 'The backup is damaged.');

const unsafePath = (name: string): ServiceError =>
  new ServiceError(422, 'SERVER_BACKUP_UNSAFE_PATH', `'${name}' may not be written.`, {
    params: { path: name },
  });

/** One part of a path that means the same folder or file to every program. */
export function isSafeSegment(segment: string, platform: NodeJS.Platform): boolean {
  if (segment === '' || segment === '.' || segment === '..' || /[\\/\0]/.test(segment)) {
    return false;
  }
  return (
    platform !== 'win32' || !(/(?::)|(?:[. ]$)/.test(segment) || RESERVED_DEVICE_NAME.test(segment))
  );
}

const isSafeName = (name: string, platform: NodeJS.Platform): boolean =>
  name.split('/').every(segment => isSafeSegment(segment, platform));

/** Throws what `readManifest` and the archive reader raise as "damaged". */
async function readManifestBytes(
  archive: FileHandle,
  archivePath: string,
  entry: ZipEntryInfo,
): Promise<Buffer> {
  if (entry.size > MAX_MANIFEST_BYTES) throw damaged();
  const chunks: Buffer[] = [];
  let size = 0;
  const { source, inflate } = await openZipEntry(archive, archivePath, entry);
  await pipeline(source, inflate, async (data: AsyncIterable<Buffer>) => {
    for await (const chunk of data) {
      size += chunk.length;
      if (size > entry.size) throw damaged();
      chunks.push(chunk);
    }
  });
  const bytes = Buffer.concat(chunks);
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc32) throw damaged();
  return bytes;
}

async function readArchive(
  archivePath: string,
): Promise<{ entries: ZipEntryInfo[]; manifest: unknown }> {
  try {
    const archive = await open(archivePath, 'r');
    try {
      const entries = await readZipEntries(archive);
      const found = entries.filter(entry => entry.name === BACKUP_MANIFEST_NAME);
      if (found.length !== 1) throw damaged();
      const bytes = await readManifestBytes(archive, archivePath, found[0] as ZipEntryInfo);
      return { entries, manifest: JSON.parse(bytes.toString('utf8')) as unknown };
    } finally {
      await archive.close();
    }
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new ServiceError(404, 'SERVER_BACKUP_NOT_FOUND', 'Backup not found.');
    }
    // A parse error quotes the content, so its message is not passed on.
    throw damaged();
  }
}

/** The real path of a root relative to the install folder, also when it does not exist yet. */
async function resolveRoot(
  installReal: string,
  name: string,
  platform: NodeJS.Platform,
): Promise<string> {
  let real = installReal;
  const segments = name.split('/');
  for (const [index, segment] of segments.entries()) {
    const next = path.join(real, segment);
    const resolved = safeRealpath(next);
    if (resolved === null) {
      // A dangling link would be followed when the folder is created.
      if (await lstat(next).catch(() => null)) throw unsafePath(name);
      real = path.join(real, ...segments.slice(index));
      break;
    }
    real = resolved;
  }
  if (
    !isPathContainedWithin(real, installReal, platform) ||
    isPathContainedWithin(real, path.join(installReal, SWAP_DIR), platform, true)
  ) {
    throw unsafePath(name);
  }
  return path.relative(installReal, real).split(path.sep).join('/');
}

/** Every name must be a config file or lie in a mission folder or the profiles folder. */
function assertSafeNames(
  manifest: BackupManifest,
  missions: readonly string[],
  isRecordedMission: (name: string) => boolean,
  platform: NodeJS.Platform,
): void {
  for (const mission of [...missions, ...(manifest.mission ? [manifest.mission] : [])]) {
    const isMissionFolder = /^mpmissions\/[^/]+$/.test(mission) || isRecordedMission(mission);
    if (!isSafeName(mission, platform) || !isMissionFolder) throw unsafePath(mission);
  }
  if (!isSafeName(manifest.profiles, platform)) throw unsafePath(manifest.profiles);
  const folders = [...missions, manifest.profiles];
  for (const { name } of manifest.files) {
    const allowed =
      CONFIG_FILES.includes(name) || folders.some(folder => name.startsWith(`${folder}/`));
    if (!isSafeName(name, platform) || !allowed) throw unsafePath(name);
  }
  for (const name of manifest.directories) {
    const allowed = folders.some(folder => name === folder || name.startsWith(`${folder}/`));
    if (!isSafeName(name, platform) || !allowed) throw unsafePath(name);
  }
}

/** What the restore replaces or removes, as real paths that do not contain one another. */
async function planRoots(
  manifest: BackupManifest,
  folders: readonly string[],
  installReal: string,
  platform: NodeJS.Platform,
): Promise<RestoreRoot[]> {
  const fold = (name: string): string => (platform === 'win32' ? name.toLowerCase() : name);
  const files = new Set(manifest.files.map(file => file.name));
  const held: { name: string; staged: boolean }[] = [];
  for (const name of CONFIG_FILES) {
    if (files.has(name)) {
      held.push({ name, staged: true });
    } else if (
      REMOVABLE_FILES.includes(name) &&
      (await lstat(path.join(installReal, name)).catch(() => null))
    ) {
      held.push({ name, staged: false });
    }
  }
  // A folder the backup does not hold was missing when it was made, and stays as it is.
  const directories = new Set(manifest.directories);
  for (const name of folders) {
    if (directories.has(name)) held.push({ name, staged: true });
  }
  const roots: RestoreRoot[] = [];
  for (const root of held) {
    const target = await resolveRoot(installReal, root.name, platform);
    const key = fold(`${target}/`);
    const overlaps = roots.some(other => {
      const otherKey = fold(`${other.target}/`);
      return key.startsWith(otherKey) || otherKey.startsWith(key);
    });
    if (overlaps) throw unsafePath(root.name);
    roots.push({ ...root, target });
  }

  return roots;
}

/** The one archive entry of each file in the manifest; each file must belong to a staged root. */
function matchEntries(
  manifest: BackupManifest,
  archived: readonly ZipEntryInfo[],
  roots: readonly RestoreRoot[],
): Map<string, ZipEntryInfo> {
  const byName = new Map<string, ZipEntryInfo[]>();
  for (const entry of archived) {
    byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  }
  const entries = new Map<string, ZipEntryInfo>();
  for (const file of manifest.files) {
    const [entry, ...others] = byName.get(file.name) ?? [];
    const isHeld = roots.some(
      root => root.staged && (file.name === root.name || file.name.startsWith(`${root.name}/`)),
    );
    if (!entry || others.length > 0 || entry.size !== file.size || !isHeld) throw damaged();
    if (entries.has(file.name)) throw damaged();
    entries.set(file.name, entry);
  }

  return entries;
}

/** Reads and checks a backup before anything is written. Every failure says which check it was. */
export async function readRestorePlan(
  archivePath: string,
  server: Pick<Server, 'id' | 'installPath' | 'profilePath' | 'missionPath'>,
  platform: NodeJS.Platform = process.platform,
): Promise<RestorePlan> {
  const archive = await readArchive(archivePath);
  const version = (archive.manifest as { formatVersion?: unknown } | null)?.formatVersion;
  if (typeof version !== 'number') throw damaged();
  if (version !== BACKUP_FORMAT_VERSION) {
    throw new ServiceError(
      422,
      'SERVER_BACKUP_UNSUPPORTED_VERSION',
      'This version of Aegis cannot restore the backup.',
    );
  }
  const parsed = backupManifestSchema.safeParse(archive.manifest);
  if (!parsed.success) throw damaged();
  const manifest = parsed.data;
  if (manifest.serverId !== server.id) {
    throw new ServiceError(422, 'SERVER_BACKUP_FOREIGN', 'The backup belongs to another server.');
  }

  const installReal = await realpath(server.installPath);
  const fold = (name: string): string => (platform === 'win32' ? name.toLowerCase() : name);
  const relative = (value: string): string =>
    path
      .relative(installReal, path.resolve(installReal, value.replace(/\\/g, '/')))
      .split(path.sep)
      .join('/');
  if (fold(manifest.profiles) !== fold(relative(server.profilePath))) {
    throw new ServiceError(
      422,
      'SERVER_BACKUP_PROFILE_MISMATCH',
      'The backup uses another profiles folder than this server.',
    );
  }

  const recorded = fold(relative(server.missionPath));
  const missions = [...new Set(manifest.missions)];
  assertSafeNames(manifest, missions, name => fold(name) === recorded, platform);
  const roots = await planRoots(manifest, [...missions, manifest.profiles], installReal, platform);
  const entries = matchEntries(manifest, archive.entries, roots);

  return { archivePath, manifest, entries, roots };
}

/**
 * A restored file keeps the mode of the one it replaces. Files with passwords are never wider than
 * Aegis writes them. Windows has no such modes.
 */
async function keepMode(staged: string, replaced: string, name: string): Promise<void> {
  if (process.platform === 'win32') return;
  const current = await stat(replaced).then(
    info => info.mode & 0o777,
    () => undefined,
  );
  if (BATTLEYE_CONFIG.test(name)) await chmod(staged, (current ?? 0o600) & 0o600);
  else if (current !== undefined) await chmod(staged, current);
  else if (name === 'serverDZ.cfg') await chmod(staged, 0o600);
}

async function extractRoot({
  archive,
  plan,
  root,
  base,
  replaced,
  signal,
  onBytes,
}: {
  archive: FileHandle;
  plan: RestorePlan;
  root: RestoreRoot;
  base: string;
  /** Where the root is now. */
  replaced: string;
  signal: AbortSignal;
  onBytes: (bytes: number) => void;
}): Promise<void> {
  const rootName = root.name;
  const below = (name: string): string[] => name.slice(rootName.length).split('/').filter(Boolean);
  const inside = (name: string): string => path.join(base, ...below(name));
  const holds = (name: string): boolean => name === rootName || name.startsWith(`${rootName}/`);

  for (const directory of plan.manifest.directories.filter(holds)) {
    signal.throwIfAborted();
    await mkdir(inside(directory), { recursive: true });
  }
  for (const file of plan.manifest.files.filter(entry => holds(entry.name))) {
    signal.throwIfAborted();
    const target = inside(file.name);
    await mkdir(path.dirname(target), { recursive: true });
    const hash = crypto.createHash('sha256');
    const entry = plan.entries.get(file.name);
    if (!entry) throw damaged();
    await extractZipEntry(archive, plan.archivePath, entry, {
      targetPath: target,
      onChunk: chunk => {
        signal.throwIfAborted();
        hash.update(chunk);
        onBytes(chunk.length);
      },
    });
    if (hash.digest('hex') !== file.sha256) throw damaged();
    await keepMode(target, path.join(replaced, ...below(file.name)), file.name);
  }
}

/** Unpacks the staged roots into the swap folder and checks every file against the manifest. */
export async function extractRoots(
  plan: RestorePlan,
  installReal: string,
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
): Promise<void> {
  await mkdir(path.join(installReal, SWAP_DIR, 'new'), { recursive: true, mode: 0o700 });
  const archive = await open(plan.archivePath, 'r');
  try {
    for (const [index, root] of plan.roots.entries()) {
      if (!root.staged) continue;
      const base = stagedPath(installReal, index);
      const replaced = path.join(installReal, root.target);
      await extractRoot({ archive, plan, root, base, replaced, signal, onBytes });
    }
  } catch (err) {
    signal.throwIfAborted();
    // Two names that the file system treats as one are a broken archive as well.
    if (err instanceof ZipArchiveInvalidError || (err as NodeJS.ErrnoException).code === 'EEXIST') {
      throw damaged();
    }
    throw err;
  } finally {
    await archive.close();
  }
}
