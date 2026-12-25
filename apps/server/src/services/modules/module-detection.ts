import { readdirSync } from 'node:fs';
import path from 'node:path';

import { MOD_LOAD_TARGET, modFolderNameSchema } from '@aegis/api-contracts';
import type { ModuleManifest } from '@aegis/module-api';

import { type FolderedMod, resolveModFolders } from '../server/mod-folders';

function readNames(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    // A missing or unreadable folder contributes nothing.
    return [];
  }
}

/**
 * Ids of the modules whose required addon files are in the mods the server loads. Reads names
 * only, inside the install folder.
 */
export function detectModules(
  installPath: string,
  mods: FolderedMod[],
  manifests: readonly ModuleManifest[],
): Set<string> {
  // An entry without a folder name never counts, even if start would find a folder for it.
  const loaded = mods.filter(
    mod =>
      mod.enabled &&
      mod.loadTarget !== MOD_LOAD_TARGET.CLIENT_OPTIONAL &&
      mod.folderName.trim() !== '',
  );
  const files = new Set<string>();
  // Nothing to look for without a required addon; a non-absolute path is never read.
  const read =
    manifests.some(manifest => manifest.requires.addons.length > 0) && path.isAbsolute(installPath);
  for (const { folderName } of read ? resolveModFolders(installPath, loaded).mods : []) {
    // The stored name is untrusted: only a plain `@` folder is ever joined to the install path.
    if (modFolderNameSchema.safeParse(folderName).data !== folderName) continue;
    const modDir = path.join(installPath, folderName);
    for (const entry of readNames(modDir)) {
      if (entry.toLowerCase() !== 'addons') continue;
      for (const file of readNames(path.join(modDir, entry))) files.add(file.toLowerCase());
    }
  }

  return new Set(
    manifests
      .filter(manifest => manifest.requires.addons.every(addon => files.has(addon.toLowerCase())))
      .map(manifest => manifest.id),
  );
}
