import crypto from 'node:crypto';
import {
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  rename,
  unlink,
  utimes,
} from 'node:fs/promises';
import path from 'node:path';

import type { RestoreLogArchiveResponseDto } from '@aegis/api-contracts';

import {
  extractZipEntry,
  readZipEntries,
  ZIP32_MAX_BYTES,
  ZipArchiveInvalidError,
  type ZipEntryInfo,
} from '../archive/zip-reader';
import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';

import { classifyProfileLogFile, INSTALL_ENTRY_PREFIX } from './server-log-inventory';

const ARCHIVE_DATE_EXTRACT = /^logs-(\d{4}-\d{2}-\d{2})(?:-\d+)?\.zip$/;
/** `link` error codes of file systems without hard links (exFAT, FAT, some mounts). */
const NO_HARD_LINK_CODES = ['EPERM', 'ENOTSUP', 'ENOSYS'];

export interface RestoreLogArchiveOptions {
  archivePath: string;
  archiveFileName: string;
  /** Where profiles entries go (created if missing), or `null` when unavailable. */
  profilesDir: string | null;
  /** Where `install/` entries go (never created), or `null` when unavailable. */
  installDir?: string | null;
  platform?: NodeJS.Platform;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

/**
 * Moves `tmpPath` to `targetPath` without replacing a file. Without hard links it renames after an
 * existence check; the per-server lock keeps other restores and cleanups out of that gap.
 */
async function moveIntoPlace(tmpPath: string, targetPath: string): Promise<'restored' | 'skipped'> {
  try {
    await link(tmpPath, targetPath);
  } catch (err) {
    if (!NO_HARD_LINK_CODES.includes((err as NodeJS.ErrnoException).code ?? '')) {
      throw err;
    }
    if (await pathExists(targetPath)) {
      return 'skipped';
    }
    await rename(tmpPath, targetPath);
  }
  return 'restored';
}

/** Writes through a temp file and moves it into place, so a target is never partial or replaced. */
async function restoreEntry(params: {
  archive: FileHandle;
  archivePath: string;
  entry: ZipEntryInfo;
  targetPath: string;
  mtime: Date | null;
}): Promise<'restored' | 'skipped'> {
  if (await pathExists(params.targetPath)) {
    return 'skipped';
  }
  const tmpPath = path.join(
    path.dirname(params.targetPath),
    `.${path.basename(params.targetPath)}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await extractZipEntry(params.archive, params.archivePath, params.entry, {
      targetPath: tmpPath,
    });
    if (params.mtime) {
      await utimes(tmpPath, params.mtime, params.mtime);
    }
    return await moveIntoPlace(tmpPath, params.targetPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      return 'skipped';
    }
    throw err;
  } finally {
    await unlink(tmpPath).catch(() => undefined);
  }
}

/** Only one optional `install/` prefix is accepted; the rest must be a plain log file name. */
function parseEntry(entry: ZipEntryInfo) {
  const inInstall = entry.name.startsWith(INSTALL_ENTRY_PREFIX);
  const name = inInstall ? entry.name.slice(INSTALL_ENTRY_PREFIX.length) : entry.name;
  return classifyProfileLogFile(name) === null ? [] : [{ entry, name, inInstall }];
}

/** A failure here is reported per profiles entry, so install entries can still be restored. */
async function ensureProfilesDir(
  profilesDir: string | null,
): Promise<{ real: string | null; failure?: string }> {
  if (!profilesDir) {
    return { real: null };
  }
  try {
    await mkdir(profilesDir, { recursive: true });
  } catch (err) {
    return { real: null, failure: (err as Error).message };
  }
  const real = safeRealpath(profilesDir);
  return real
    ? { real }
    : { real, failure: 'Failed to resolve profiles directory for archive restore.' };
}

function countOutcome(
  result: RestoreLogArchiveResponseDto,
  outcome: 'restored' | 'skipped',
  folder: RestoreLogArchiveResponseDto['restoredFolders'][number],
  bytes: number,
): void {
  if (outcome === 'skipped') {
    result.skippedExisting += 1;
    return;
  }
  result.restoredFiles += 1;
  result.restoredBytes += bytes;
  if (!result.restoredFolders.includes(folder)) {
    result.restoredFolders.push(folder);
  }
}

/** One entry that cannot be written is reported; a damaged archive still fails the restore. */
async function restoreAndCount(
  result: RestoreLogArchiveResponseDto,
  folder: RestoreLogArchiveResponseDto['restoredFolders'][number],
  params: Parameters<typeof restoreEntry>[0],
): Promise<void> {
  try {
    countOutcome(result, await restoreEntry(params), folder, params.entry.size);
  } catch (err) {
    if (err instanceof ZipArchiveInvalidError) {
      throw err;
    }
    result.errors.push(`Failed to restore '${params.entry.name}': ${(err as Error).message}`);
  }
}

/**
 * Unpacks allowlisted DayZ log files from a `.zip` archive back into the folder each came from,
 * without overwriting existing files or deleting the archive. Restored files get the archive's
 * date as mtime so they never pass for the live log; a later cleanup may archive them again.
 */
export async function restoreLogArchive(
  options: RestoreLogArchiveOptions,
): Promise<RestoreLogArchiveResponseDto> {
  const platform = options.platform ?? process.platform;
  const archive = await open(options.archivePath, 'r');
  try {
    const entries = (await readZipEntries(archive)).flatMap(parseEntry);
    if (entries.reduce((sum, { entry }) => sum + entry.size, 0) > ZIP32_MAX_BYTES) {
      throw new ZipArchiveInvalidError('The log archive is too large to restore.');
    }

    const profiles = await ensureProfilesDir(options.profilesDir);
    const installReal = options.installDir ? safeRealpath(options.installDir) : null;

    const dateMatch = ARCHIVE_DATE_EXTRACT.exec(options.archiveFileName);
    const mtime = dateMatch ? new Date(`${dateMatch[1]}T12:00:00.000Z`) : null;
    const result: RestoreLogArchiveResponseDto = {
      fileName: options.archiveFileName,
      restoredFiles: 0,
      skippedExisting: 0,
      restoredBytes: 0,
      restoredFolders: [],
      errors: [],
    };

    for (const { entry, name, inInstall } of entries) {
      const folder = inInstall ? 'install' : 'profiles';
      const rootReal = inInstall ? installReal : profiles.real;
      if (!rootReal) {
        const reason =
          (inInstall ? undefined : profiles.failure) ?? `the ${folder} folder is unavailable.`;
        result.errors.push(`Failed to restore '${entry.name}': ${reason}`);
        continue;
      }
      const targetPath = path.join(rootReal, name);
      if (!isPathContainedWithin(targetPath, rootReal, platform)) {
        continue;
      }
      await restoreAndCount(result, folder, {
        archive,
        archivePath: options.archivePath,
        entry,
        targetPath,
        mtime,
      });
    }
    return result;
  } finally {
    await archive.close();
  }
}
