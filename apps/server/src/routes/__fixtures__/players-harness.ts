import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../../__fixtures__/session-token';
import { buildApp } from '../../app/app';
import { loadEnv } from '../../config/env';
import {
  FakePlayerRcon,
  PLAYERS_REPLY,
} from '../../services/players/__fixtures__/fake-player-rcon';
import { FakeProcessManager } from '../../services/server/__fixtures__/fake-process-manager';
import { FakeRconSessions } from '../../services/server/__fixtures__/fake-rcon-session';

export const RUNNING_ID = '33333333-3333-4333-a333-333333333333';
export const STOPPED_ID = '44444444-4444-4444-a444-444444444444';
export const PASSWORD = 'Rcon!Pass_42';
/** The player in slot 0 of `PLAYERS_REPLY`; slot 1 has no GUID. */
export const GUID_ONE = '0123456789abcdef0123456789abcdef';
export const GUID_TWO = 'fedcba9876543210fedcba9876543210';

export interface Harness {
  app: FastifyInstance;
  db: DatabaseInstance;
  players: FakePlayerRcon;
  stopRcon: FakeRconSessions;
  adminToken: string;
  /** Both servers are installed here; its profile folder does not exist yet. */
  installDir: string;
  dataDir: string;
  profileDir: string;
  bansPath: string;
  whitelistPath: string;
}

const open: Harness[] = [];

export async function createHarness(): Promise<Harness> {
  const installDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-pl-install-')));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-pl-data-'));
  const db = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  const row = {
    installPath: installDir,
    profilePath: 'profiles',
    missionPath: 'mpmissions/dayzOffline.chernarusplus',
    rconPassword: PASSWORD,
    createdAt: now,
    updatedAt: now,
  };
  db.db
    .insert(servers)
    .values([
      {
        ...row,
        id: RUNNING_ID,
        name: 'Running',
        status: 'running',
        processPid: 4242,
        processStartToken: 'token-4242',
        processStartedAt: new Date(1_000),
      },
      { ...row, id: STOPPED_ID, name: 'Stopped', status: 'stopped', gamePort: 2402 },
    ])
    .run();

  const processes = new FakeProcessManager();
  processes.alive.set(4242, 'token-4242');
  const players = new FakePlayerRcon();
  players.commandResult = (_target, command) => ({
    ok: true,
    response: command === 'players' ? PLAYERS_REPLY : '',
  });
  const stopRcon = new FakeRconSessions();
  const app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
      DSM_DATA_DIR: dataDir,
    }),
    db,
    processManager: processes,
    readinessProbe: async () => false,
    rconSessionFactory: stopRcon.factory,
    playerRconFactory: players.factory,
  });
  await app.ready();

  const profileDir = path.join(installDir, 'profiles');
  const harness: Harness = {
    app,
    db,
    players,
    stopRcon,
    adminToken: signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken,
    installDir,
    dataDir,
    profileDir,
    bansPath: path.join(profileDir, 'BattlEye', 'bans.txt'),
    whitelistPath: path.join(installDir, 'whitelist.txt'),
  };
  open.push(harness);
  return harness;
}

export async function disposeHarnesses(): Promise<void> {
  for (const h of open.splice(0)) {
    await h.app.close();
    h.db.close();
    fs.rmSync(h.installDir, { recursive: true, force: true });
    fs.rmSync(h.dataDir, { recursive: true, force: true });
  }
}

export function request(
  h: Harness,
  method: 'GET' | 'POST' | 'DELETE',
  route: string,
  { payload, serverId = STOPPED_ID }: { payload?: object; serverId?: string } = {},
) {
  return h.app.inject({
    method,
    url: `/api/v1/servers/${serverId}/${route}`,
    headers: { authorization: `Bearer ${h.adminToken}` },
    payload,
  });
}

export function writeBans(h: Harness, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(h.bansPath), { recursive: true });
  fs.writeFileSync(h.bansPath, content);
}

/** Whether any file under the data folder holds exactly these bytes. */
export function hasBackupOf(h: Harness, content: Buffer): boolean {
  return fs
    .readdirSync(h.dataDir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .some(entry => fs.readFileSync(path.join(entry.parentPath, entry.name)).equals(content));
}

/** Windows allows file symlinks only with developer mode or elevation. */
export const CAN_LINK_FILES = (() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-link-probe-'));
  try {
    fs.symlinkSync(path.join(dir, 'target'), path.join(dir, 'link'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

/** A directory link that needs no privilege on Windows. */
export function linkDirectory(target: string, link: string): void {
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}
