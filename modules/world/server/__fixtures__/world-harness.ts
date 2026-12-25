import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { servers } from '@aegis/module-api/server';
import { type DatabaseInstance, initDatabase } from '@aegis/module-api/server/testing';

export const SERVER_ID = '11111111-1111-4111-a111-111111111111';

export interface WorldHarness {
  db: DatabaseInstance;
  root: string;
  installPath: string;
  profileDir: string;
  missionDir: string;
  setStatus(status: 'running' | 'stopped'): void;
  write(relative: string, content: string | Buffer): string;
  dispose(): void;
}

/** A temp install folder (profiles + mpmissions) and an in-memory DB with one server row. */
export function createWorldHarness(
  options: { status?: 'running' | 'stopped'; missionPath?: string } = {},
): WorldHarness {
  const root = mkdtempSync(path.join(tmpdir(), 'aegis-world-'));
  const installPath = path.join(root, 'server');
  const profileDir = path.join(installPath, 'profiles');
  const missionName = options.missionPath ?? 'dayzOffline.testmap';
  const missionDir = path.join(installPath, 'mpmissions', missionName);
  mkdirSync(profileDir, { recursive: true });
  mkdirSync(missionDir, { recursive: true });

  const db = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  db.db
    .insert(servers)
    .values({
      id: SERVER_ID,
      name: 'World test',
      status: options.status ?? 'running',
      installPath,
      profilePath: 'profiles',
      missionPath: missionName,
      gamePort: 2302,
      queryPort: 27016,
      processPid: null,
      processStartToken: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  return {
    db,
    root,
    installPath,
    profileDir,
    missionDir,
    setStatus(status) {
      db.sqlite.prepare('UPDATE servers SET status = ?').run(status);
    },
    write(relative, content) {
      const target = path.join(root, relative);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
      return target;
    },
    dispose() {
      db.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
