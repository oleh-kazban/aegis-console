import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { type DatabaseInstance, type NewServerMod, serverMods, servers } from '@aegis/database';

export const MISSION = 'dayzOffline.testmap';

export function writeFileAt(root: string, relative: string, content = 'x'): void {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** A mod folder holding one addon file, as Expansion AI ships it by default. */
export function writeAddon(
  install: string,
  folder: string,
  file = 'ai_scripts.pbo',
  addons = 'addons',
): void {
  writeFileAt(install, path.join(folder, addons, file));
}

export function insertServer(db: DatabaseInstance, id: string, installPath: string): void {
  const now = new Date();
  db.db
    .insert(servers)
    .values({
      id,
      name: `Server ${id.slice(0, 4)}`,
      status: 'stopped',
      installPath,
      profilePath: 'profiles',
      missionPath: `mpmissions/${MISSION}`,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

export function insertMod(
  db: DatabaseInstance,
  serverId: string,
  folderName: string,
  over: Partial<NewServerMod> = {},
): void {
  const now = new Date();
  db.db
    .insert(serverMods)
    .values({
      id: randomUUID(),
      serverId,
      folderName,
      name: folderName,
      createdAt: now,
      updatedAt: now,
      ...over,
    })
    .run();
}
