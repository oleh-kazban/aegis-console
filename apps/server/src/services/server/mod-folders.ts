import fs from 'node:fs';
import path from 'node:path';

import { MOD_LOAD_TARGET, modFolderNameSchema } from '@aegis/api-contracts';
import type { ServerMod } from '@aegis/database';

const META_READ_LIMIT = 64 * 1024;

export type FolderedMod = Pick<
  ServerMod,
  'name' | 'workshopId' | 'folderName' | 'enabled' | 'loadTarget' | 'loadOrder'
>;

export interface ModFolderResolution<T> {
  /** The given mods, each launched one carrying the folder found on disk. */
  mods: T[];
  /** How many folder problems there are, or `null` when every launched mod has a usable one. */
  problem: string | null;
  /** One sentence per problem, naming the mods. */
  details: string[];
}

interface DiskFolder {
  name: string;
  publishedId: string | null;
}

/**
 * The `@folder` name Aegis suggests for a title: spaces and slashes become `-`, only letters,
 * digits, `-` and `_` stay. `null` when no letter or digit is left.
 */
export function safeModFolderName(title: string): string | null {
  const safe = title
    .normalize('NFC')
    .trim()
    .replace(/[\s/\\]+/g, '-')
    .replace(/[^\p{L}\p{Nd}_-]/gu, '')
    .replace(/-{2,}/g, '-');
  return /[\p{L}\p{Nd}]/u.test(safe) ? `@${safe}`.slice(0, 128) : null;
}

/** The Workshop ID in the folder's `meta.cpp`; the file is untrusted, so the read is bounded. */
function readPublishedId(folderPath: string): string | null {
  const metaPath = path.join(folderPath, 'meta.cpp');
  try {
    // Non-blocking, so opening a pipe returns at once; Windows has no such flag.
    const fd = fs.openSync(metaPath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    try {
      if (!fs.fstatSync(fd).isFile()) return null;
      const buffer = Buffer.alloc(META_READ_LIMIT);
      const length = fs.readSync(fd, buffer, 0, META_READ_LIMIT, 0);
      const text = buffer.toString('utf8', 0, length);
      // Line by line: a multiline regex backtracks badly over a file of blank lines.
      const id = text
        .split('\n')
        .map(line => /^\s*publishedid\s*=\s*(\d{1,20})\s*;/.exec(line)?.[1])
        .find(Boolean);
      return id && !/^0+$/.test(id) ? id : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // No readable meta.cpp: there is no ID to compare.
    return null;
  }
}

/** `@` directories (links followed) directly in the install folder; `null` when it is missing. */
function listModFolders(installPath: string): DiskFolder[] | null {
  let names: string[];
  try {
    names = fs.readdirSync(installPath);
  } catch (error) {
    // A missing install folder fails the start on its own; an unreadable one finds no mods.
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : [];
  }

  names.sort((a, b) => a.localeCompare(b));
  return names.flatMap(name => {
    // Only names Aegis could store: this also keeps `;` and traversal out of the argv.
    if (modFolderNameSchema.safeParse(name).data !== name) return [];
    const folderPath = path.join(installPath, name);
    try {
      if (!fs.statSync(folderPath).isDirectory()) return [];
    } catch {
      // A dangling link is not a mod folder.
      return [];
    }
    return [{ name, publishedId: readPublishedId(folderPath) }];
  });
}

/** The folder of one mod, or the folders it could not choose between (empty when none fits). */
function findModFolder(mod: FolderedMod, folders: DiskFolder[]): string | string[] {
  const saved = mod.folderName.trim();
  const id = mod.workshopId;
  const fold = (name: string) => (process.platform === 'win32' ? name.toLowerCase() : name);

  const own = folders.find(folder => fold(folder.name) === fold(saved));
  if (own && (!id || !own.publishedId || own.publishedId === id)) {
    return saved;
  }

  const safeNames = [safeModFolderName(saved), safeModFolderName(mod.name)].flatMap(name =>
    name ? [name.toLowerCase()] : [],
  );
  const safeNamed = (candidates: DiskFolder[]) =>
    safeNames
      .map(safe => candidates.find(folder => folder.name.toLowerCase() === safe))
      .find(Boolean);

  const byId = id ? folders.filter(folder => folder.publishedId === id) : [];
  if (byId.length > 0) {
    const match = byId.length === 1 ? byId[0] : safeNamed(byId);
    return match ? match.name : byId.map(folder => folder.name);
  }

  // A folder that belongs to another Workshop item never matches by name.
  return safeNamed(folders.filter(folder => !id || !folder.publishedId))?.name ?? [];
}

/**
 * Matches every launched mod with its `@folder` in the install directory. Reads only: nothing
 * on disk or in the database changes.
 */
export function resolveModFolders<T extends FolderedMod>(
  installPath: string,
  mods: readonly T[],
): ModFolderResolution<T> {
  const folders = path.isAbsolute(installPath) ? listModFolders(installPath) : null;
  if (!folders) {
    return { mods: [...mods], problem: null, details: [] };
  }

  const problems: string[] = [];
  const resolved = mods.map(mod => {
    if (!mod.enabled || mod.loadTarget === MOD_LOAD_TARGET.CLIENT_OPTIONAL) return mod;
    const found = findModFolder(mod, folders);
    if (typeof found === 'string') return { ...mod, folderName: found };
    problems.push(
      found.length > 0
        ? `"${mod.name}" matches several folders (${found.join(', ')}).`
        : `"${mod.name}" has no folder (saved as "${mod.folderName}").`,
    );
    return mod;
  });

  // Two mods on one folder would load only one of them.
  const users = new Map<string, string[]>();
  for (const mod of resolved) {
    if (!mod.enabled || mod.loadTarget === MOD_LOAD_TARGET.CLIENT_OPTIONAL) continue;
    const key = mod.folderName.trim().toLowerCase();
    if (key) users.set(key, [...(users.get(key) ?? []), `"${mod.name}"`]);
  }
  for (const names of users.values()) {
    if (names.length > 1) problems.push(`${names.join(' and ')} use the same folder.`);
  }

  const noun = problems.length === 1 ? 'problem' : 'problems';
  return {
    mods: resolved,
    problem:
      problems.length > 0
        ? `Mod folders not resolved: ${problems.length} ${noun}. Fix the folders in the server folder or the @folder names on the Mods page.`
        : null,
    details: problems,
  };
}
