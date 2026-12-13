import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, encryptVaultSecret, initDatabase, servers } from '@aegis/database';
import type { ManagedProcess, SpawnSpec } from '@aegis/platform';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';
import { FakeRconSessions } from '../services/server/__fixtures__/fake-rcon-session';
import { getBattlEyeConfigFilename } from '../services/server/battleye-config.service';

const SERVER_ID = '77777777-7777-4777-a777-777777777777';

describe('POST /:id/start BattlEye RCON config', () => {
  let tempRoot: string;
  let installPath: string;
  let db: DatabaseInstance;
  let app: FastifyInstance;
  let processes: FakeProcessManager;
  let battlEyeDir: string;
  let configFile: string;
  let spawnCalls: SpawnSpec[];
  let configAtSpawn: string | null;

  beforeEach(async () => {
    tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-start-battleye-')));
    installPath = path.join(tempRoot, 'install');
    fs.mkdirSync(installPath);

    db = initDatabase({ dbPath: ':memory:' });
    const now = new Date();
    db.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'Chernarus',
        installPath,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        rconPort: 2410,
        rconPassword: 'Rcon!Pass_42',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    processes = new FakeProcessManager();
    spawnCalls = processes.spawnCalls;
    configAtSpawn = null;
    const spawn = processes.spawn.bind(processes);
    battlEyeDir = path.join(installPath, 'profiles', 'BattlEye');
    configFile = path.join(battlEyeDir, getBattlEyeConfigFilename());
    processes.spawn = async (spec: SpawnSpec): Promise<ManagedProcess> => {
      configAtSpawn = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : null;
      return spawn(spec);
    };

    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: path.join(tempRoot, 'data'),
      }),
      db,
      processManager: processes,
      readinessProbe: async () => false,
      rconSessionFactory: new FakeRconSessions().factory,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  const request = (method: 'GET' | 'POST', action = '') =>
    app.inject({
      method,
      url: `/api/v1/servers/${SERVER_ID}${action}`,
      headers: {
        authorization: `Bearer ${signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken}`,
      },
    });

  const start = async () => {
    const response = await request('POST', '/start');
    expect(response.statusCode).toBe(200);
  };

  const update = (set: Partial<typeof servers.$inferInsert>) =>
    db.db.update(servers).set(set).where(eq(servers.id, SERVER_ID)).run();

  it('passes -BEpath as the absolute BattlEye folder inside the profile directory', async () => {
    await start();

    expect(spawnCalls[0]?.args).toContain(
      `-BEpath=${path.join(installPath, 'profiles', 'BattlEye')}`,
    );
  });

  it('has the BattlEye config with the saved RCON settings on disk when the process spawns', async () => {
    await start();

    expect(configAtSpawn?.split('\n')).toEqual(
      expect.arrayContaining(['RConPort 2410', 'RConPassword Rcon!Pass_42']),
    );
  });

  describe('on a restart', () => {
    let oldConfig: string;

    const restart = async () => {
      update({ status: 'running' });
      expect((await request('POST', '/restart')).statusCode).toBe(200);
      processes.exit(1000);
      await vi.waitFor(() => expect(spawnCalls).toHaveLength(2));
    };

    beforeEach(async () => {
      await start();
      oldConfig = fs.readFileSync(configFile, 'utf8');
      update({ rconPort: 2555, rconPassword: 'Changed_Pass_7' });
    });

    it('writes the config again from the current settings', async () => {
      await restart();

      expect(configAtSpawn?.split('\n')).toEqual(
        expect.arrayContaining(['RConPort 2555', 'RConPassword Changed_Pass_7']),
      );
    });

    it('backs up the config it replaces', async () => {
      await restart();

      const backupRoot = path.join(tempRoot, 'data', 'backups', 'configs');
      const backups = fs
        .readdirSync(backupRoot, { recursive: true, encoding: 'utf8' })
        .map(entry => path.join(backupRoot, entry))
        .filter(entry => fs.statSync(entry).isFile())
        .map(entry => fs.readFileSync(entry, 'utf8'));
      expect(backups).toContain(oldConfig);
    });

    it('removes a stale active config', async () => {
      const stale = path.join(
        battlEyeDir,
        getBattlEyeConfigFilename().replace('.cfg', '_active_1a2b3c.cfg'),
      );
      fs.writeFileSync(stale, 'RConPassword stale\n');

      await restart();

      expect(fs.existsSync(stale)).toBe(false);
    });
  });

  describe('without a saved RCON password', () => {
    beforeEach(() => {
      update({ rconPassword: null });
    });

    it('starts and writes no config', async () => {
      await start();

      expect(spawnCalls).toHaveLength(1);
      expect(fs.existsSync(configFile)).toBe(false);
    });

    it('leaves an existing config byte-for-byte', async () => {
      const existing = Buffer.from('RConPassword by-hand\r\nRConPort 9999\r\n\r\n');
      fs.mkdirSync(battlEyeDir, { recursive: true });
      fs.writeFileSync(configFile, existing);

      await start();

      expect(fs.readFileSync(configFile)).toEqual(existing);
    });
  });

  describe.each([
    {
      name: 'the config cannot be written',
      reason: /BattlEye/,
      arrange: () => {
        // A file where the BattlEye folder belongs.
        fs.mkdirSync(path.dirname(battlEyeDir), { recursive: true });
        fs.writeFileSync(battlEyeDir, '');
      },
    },
    {
      name: 'the saved password cannot be decrypted',
      reason: /credentials|vault/i,
      arrange: () => {
        update({
          rconPasswordEncrypted: encryptVaultSecret('Rcon!Pass_42', randomBytes(32)),
          rconPassword: null,
        });
      },
    },
  ])('when $name', ({ arrange, reason }) => {
    let response: Awaited<ReturnType<typeof request>>;

    beforeEach(async () => {
      arrange();
      response = await request('POST', '/start');
    });

    it('refuses the start with the reason', () => {
      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        errorCode: 'SERVER_START_FAILED',
        params: { reason: expect.stringMatching(reason) },
      });
    });

    // Read from the row and the list: the detail route cannot serve an undecryptable password.
    it('spawns nothing and records the server as failed', () => {
      expect(spawnCalls).toEqual([]);
      expect(db.db.select().from(servers).where(eq(servers.id, SERVER_ID)).get()).toMatchObject({
        status: 'failed',
        lastExitReason: 'start_failed',
      });
    });

    it('keeps the RCON password out of the response and the status', async () => {
      const list = await app.inject({
        method: 'GET',
        url: '/api/v1/servers',
        headers: {
          authorization: `Bearer ${signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken}`,
        },
      });

      expect(list.statusCode).toBe(200);
      expect(response.body).not.toContain('Rcon!Pass_42');
      expect(list.body).not.toContain('Rcon!Pass_42');
    });
  });
});
