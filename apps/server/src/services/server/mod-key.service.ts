import { and, eq, ne } from 'drizzle-orm';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  type DsmDatabase,
  type Server,
  type ServerMod,
  serverModKeys,
  serverMods,
} from '@aegis/database';

import { isPathContainedWithin, safeLstat, safeRealpath, safeStat } from './server-path-safety';

export interface DiscoveredBikey {
  fileName: string;
  fileNameLower: string;
  sourcePath: string;
  sourceRelPath: string;
  sha256: string;
}

export interface ModKeySyncSummary {
  copied: string[];
  removed: string[];
  skippedExternal: string[];
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function collectBikeysFromDir(
  absKeyDir: string,
  keyDirName: string,
  seenLower: Set<string>,
): DiscoveredBikey[] {
  let files: fs.Dirent[];
  try {
    files = fs.readdirSync(absKeyDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results: DiscoveredBikey[] = [];
  for (const file of files) {
    if (file.isSymbolicLink() || !file.isFile()) continue;
    if (!file.name.toLowerCase().endsWith('.bikey')) continue;
    const lower = file.name.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);

    const sourcePath = path.join(absKeyDir, file.name);
    results.push({
      fileName: file.name,
      fileNameLower: lower,
      sourcePath,
      sourceRelPath: `${keyDirName}/${file.name}`,
      sha256: sha256File(sourcePath),
    });
  }
  return results;
}

/**
 * Finds all regular `*.bikey` files inside a mod's `keys/` or `key/` subdirectories
 * (case-insensitive, skipping symlinks).
 */
export function discoverModBikeys(modDir: string): DiscoveredBikey[] {
  const modReal = safeRealpath(modDir);
  if (!modReal) return [];

  let topEntries: fs.Dirent[];
  try {
    topEntries = fs.readdirSync(modReal, { withFileTypes: true });
  } catch {
    return [];
  }

  const keyDirs = topEntries.filter(
    entry =>
      !entry.isSymbolicLink() &&
      entry.isDirectory() &&
      (entry.name.toLowerCase() === 'keys' || entry.name.toLowerCase() === 'key'),
  );

  const seenLower = new Set<string>();
  return keyDirs.flatMap(keyDir =>
    collectBikeysFromDir(path.join(modReal, keyDir.name), keyDir.name, seenLower),
  );
}

/**
 * Manages `.bikey` signature distribution into `<installPath>/keys/` with a SQLite ownership
 * ledger (`server_mod_keys`), reference counting across enabled mods, and strict protection of
 * vanilla / operator-placed keys (DSM-00337, DSM-00338).
 */
export class ModKeyService {
  constructor(
    private readonly db: DsmDatabase,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** Copies and reconciles a mod's `.bikey` files into `<server.installPath>/keys/`. */
  public syncModKeys(server: Server, mod: ServerMod): ModKeySyncSummary {
    const summary: ModKeySyncSummary = { copied: [], removed: [], skippedExternal: [] };
    const installReal = safeRealpath(server.installPath);
    if (!installReal || !mod.folderName.trim()) {
      return summary;
    }

    const modDir = path.join(installReal, mod.folderName.trim());
    if (!safeStat(modDir).exists) {
      return summary;
    }

    const keysDir = path.join(installReal, 'keys');
    fs.mkdirSync(keysDir, { recursive: true });
    const keysDirReal = safeRealpath(keysDir);
    if (!keysDirReal || !isPathContainedWithin(keysDirReal, installReal, this.platform, false)) {
      return summary;
    }

    const discovered = discoverModBikeys(modDir);
    const discoveredByLower = new Map(discovered.map(k => [k.fileNameLower, k]));

    const existingForMod = this.db
      .select()
      .from(serverModKeys)
      .where(and(eq(serverModKeys.serverId, server.id), eq(serverModKeys.modId, mod.id)))
      .all();

    // Case-insensitive name lookup: on case-sensitive filesystems `dayz.bikey` must match `DayZ.BiKey`.
    let keysOnDisk = new Map<string, string>();
    try {
      keysOnDisk = new Map(fs.readdirSync(keysDirReal).map(name => [name.toLowerCase(), name]));
    } catch {
      // Unreadable keys dir: treat as empty, the copy below surfaces any real error.
    }

    const now = new Date();
    for (const bikey of discovered) {
      this.syncSingleKey({
        serverId: server.id,
        modId: mod.id,
        keysDirReal,
        keysOnDisk,
        bikey,
        existingForMod,
        now,
        summary,
      });
    }

    this.pruneStaleKeys({
      serverId: server.id,
      modId: mod.id,
      keysDirReal,
      existingForMod,
      discoveredByLower,
      summary,
    });
    return summary;
  }

  private syncSingleKey(params: {
    serverId: string;
    modId: string;
    keysDirReal: string;
    keysOnDisk: ReadonlyMap<string, string>;
    bikey: DiscoveredBikey;
    existingForMod: (typeof serverModKeys.$inferSelect)[];
    now: Date;
    summary: ModKeySyncSummary;
  }): void {
    const { serverId, modId, keysDirReal, keysOnDisk, bikey, existingForMod, now, summary } =
      params;
    const targetPath = path.join(keysDirReal, bikey.fileName);
    /* v8 ignore if -- @preserve: unreachable, bikey.fileName comes from readdir so it holds no separators or dot segments */
    if (!isPathContainedWithin(targetPath, keysDirReal, this.platform, false)) {
      return;
    }

    const ownedByAnyMod = this.db
      .select()
      .from(serverModKeys)
      .where(
        and(
          eq(serverModKeys.serverId, serverId),
          eq(serverModKeys.keyFileNameLower, bikey.fileNameLower),
        ),
      )
      .all();

    const onDiskName = keysOnDisk.get(bikey.fileNameLower);
    const targetExists = onDiskName !== undefined;
    if (targetExists && ownedByAnyMod.length === 0) {
      summary.skippedExternal.push(bikey.fileName);
      return;
    }

    const alreadySameHashOnDisk =
      targetExists && ownedByAnyMod.some(row => row.sha256 === bikey.sha256);
    if (!alreadySameHashOnDisk) {
      fs.copyFileSync(bikey.sourcePath, path.join(keysDirReal, onDiskName ?? bikey.fileName));
      summary.copied.push(bikey.fileName);
    }

    const prevRow = existingForMod.find(row => row.keyFileNameLower === bikey.fileNameLower);
    if (prevRow) {
      this.db
        .update(serverModKeys)
        .set({
          keyFileName: bikey.fileName,
          sourceRelPath: bikey.sourceRelPath,
          sha256: bikey.sha256,
          copiedAt: now,
        })
        .where(eq(serverModKeys.id, prevRow.id))
        .run();
      return;
    }

    this.db
      .insert(serverModKeys)
      .values({
        id: crypto.randomUUID(),
        serverId,
        modId,
        keyFileName: bikey.fileName,
        keyFileNameLower: bikey.fileNameLower,
        sourceRelPath: bikey.sourceRelPath,
        sha256: bikey.sha256,
        copiedAt: now,
      })
      .run();
  }

  private pruneStaleKeys(params: {
    serverId: string;
    modId: string;
    keysDirReal: string;
    existingForMod: (typeof serverModKeys.$inferSelect)[];
    discoveredByLower: ReadonlyMap<string, DiscoveredBikey>;
    summary: ModKeySyncSummary;
  }): void {
    const { serverId, modId, keysDirReal, existingForMod, discoveredByLower, summary } = params;
    for (const oldRow of existingForMod) {
      if (discoveredByLower.has(oldRow.keyFileNameLower)) continue;
      this.db.delete(serverModKeys).where(eq(serverModKeys.id, oldRow.id)).run();
      if (
        !this.isKeyNeededByOtherEnabledMod(serverId, modId, oldRow.keyFileNameLower) &&
        this.unlinkKeySafely(keysDirReal, oldRow.keyFileName)
      ) {
        summary.removed.push(oldRow.keyFileName);
      }
    }
  }

  /** Removes Aegis-managed `.bikey` files owned by `modId` when no other enabled mod needs them. */
  public removeModKeys(server: Server, modId: string): string[] {
    const ownedRows = this.db
      .select()
      .from(serverModKeys)
      .where(and(eq(serverModKeys.serverId, server.id), eq(serverModKeys.modId, modId)))
      .all();

    if (ownedRows.length === 0) return [];

    this.db
      .delete(serverModKeys)
      .where(and(eq(serverModKeys.serverId, server.id), eq(serverModKeys.modId, modId)))
      .run();

    const installReal = safeRealpath(server.installPath);
    const keysDirReal = installReal ? safeRealpath(path.join(installReal, 'keys')) : null;
    if (!keysDirReal) return [];

    const removed: string[] = [];
    for (const row of ownedRows) {
      if (!this.isKeyNeededByOtherEnabledMod(server.id, modId, row.keyFileNameLower)) {
        if (this.unlinkKeySafely(keysDirReal, row.keyFileName)) {
          removed.push(row.keyFileName);
        }
      }
    }
    return removed;
  }

  public getTrackedKeyMapForServer(serverId: string): Map<string, string[]> {
    const rows = this.db
      .select()
      .from(serverModKeys)
      .where(eq(serverModKeys.serverId, serverId))
      .all();

    const map = new Map<string, string[]>();
    for (const row of rows) {
      const list = map.get(row.modId) ?? [];
      list.push(row.keyFileName);
      map.set(row.modId, list);
    }
    return map;
  }

  private isKeyNeededByOtherEnabledMod(
    serverId: string,
    excludingModId: string,
    keyFileNameLower: string,
  ): boolean {
    const rows = this.db
      .select({ modId: serverModKeys.modId, enabled: serverMods.enabled })
      .from(serverModKeys)
      .innerJoin(serverMods, eq(serverModKeys.modId, serverMods.id))
      .where(
        and(
          eq(serverModKeys.serverId, serverId),
          ne(serverModKeys.modId, excludingModId),
          eq(serverModKeys.keyFileNameLower, keyFileNameLower),
          eq(serverMods.enabled, true),
        ),
      )
      .all();
    return rows.length > 0;
  }

  private unlinkKeySafely(keysDirReal: string, keyFileName: string): boolean {
    const targetPath = path.join(keysDirReal, keyFileName);
    if (!isPathContainedWithin(targetPath, keysDirReal, this.platform, false)) {
      return false;
    }
    const stat = safeLstat(targetPath);
    if (!stat.exists || stat.stat.isDirectory()) return false;
    try {
      fs.unlinkSync(targetPath);
      return true;
    } catch {
      return false;
    }
  }
}
