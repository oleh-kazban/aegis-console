import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';

import { PlayerRosterService } from '../player-roster.service';
import { RptIdentityReader } from '../rpt-identity-reader';

import { connectLine, rptName, STEAM_ALICE } from './rpt';

/** Local time, as the log is written. */
export const at = (day: number, hour: number, minute = 0, second = 0) =>
  new Date(2026, 11, day, hour, minute, second);
export const NOW = at(12, 12).getTime();
export const DAY = 24 * 60 * 60 * 1000;
export const FILE = rptName('2026-12-10_10-00-00');

export let installDir: string;
export let profileDir: string;
export let instance: DatabaseInstance;
export let roster: PlayerRosterService;
export let server: Server;
export let warn: ReturnType<typeof vi.fn<(details: object, message: string) => void>>;

/** A temporary install folder and an in-memory database for each test of the calling file. */
export function useRptReaderHarness(): void {
  beforeEach(() => {
    installDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-rpt-')));
    profileDir = path.join(installDir, 'profiles');
    fs.mkdirSync(profileDir);
    instance = initDatabase({ dbPath: ':memory:' });
    const now = new Date();
    instance.db
      .insert(servers)
      .values({
        id: 'a',
        name: 'A',
        installPath: installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    server = instance.db.select().from(servers).get() as Server;
    roster = new PlayerRosterService({ db: instance.db });
    warn = vi.fn();
  });

  afterEach(() => {
    instance.close();
    fs.rmSync(installDir, { recursive: true, force: true });
  });
}

export const reader = (chunkBytes?: number) =>
  new RptIdentityReader({
    db: instance.db,
    roster,
    logger: { warn },
    now: () => NOW,
    chunkBytes,
  });

export function write(name: string, text: string, modifiedAt = NOW): string {
  const file = path.join(profileDir, name);
  fs.writeFileSync(file, text);
  fs.utimesSync(file, new Date(modifiedAt), new Date(modifiedAt));
  return file;
}

export function append(file: string, text: string): void {
  fs.appendFileSync(file, text);
  fs.utimesSync(file, new Date(NOW), new Date(NOW));
}

export const stored = () =>
  roster
    .list('a')
    .map(({ name, steam64, lastSeenAt }) => ({ name, steam64, lastSeenAt }))
    .sort((a, b) => a.name.localeCompare(b.name));
export const names = () => stored().map(player => player.name);
export const line = (time: string, name = 'Alice', steam64 = STEAM_ALICE) =>
  `${connectLine(time, name, steam64)}\n`;
