import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

const SERVER_ID = '55555555-5555-4555-a555-555555555555';
const OLD_RPT = 'DayZServer_x64_2026-11-17_10-00-00.RPT';
const NEW_RPT = 'DayZServer_x64_2026-11-17_12-00-00.RPT';

describe('GET /servers/:id/logs/rpt/stream follows a restart (AC-1)', () => {
  let installDir: string;
  let profilesDir: string;
  let dbi: DatabaseInstance;
  let app: FastifyInstance;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  beforeEach(async () => {
    installDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-logs-rotation-'));
    profilesDir = path.join(installDir, 'profiles');
    fs.mkdirSync(profilesDir, { recursive: true });
    fs.writeFileSync(path.join(profilesDir, OLD_RPT), 'first boot\n');
    dbi = initDatabase({ dbPath: ':memory:' });
    const now = new Date();
    dbi.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'Logs Target',
        installPath: installDir,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
      processManager: new FakeProcessManager(),
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
  });

  afterEach(async () => {
    await reader?.cancel().catch(() => undefined);
    await app.close();
    dbi.close();
    fs.rmSync(installDir, { recursive: true, force: true });
  });

  it('sends log.rotated and the first lines of the new file when a newer RPT appears', async () => {
    const token = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const res = await fetch(
      `http://127.0.0.1:${port}/api/v1/servers/${SERVER_ID}/logs/rpt/stream`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(res.status).toBe(200);
    reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let received = '';
    const readUntil = async (needle: string) => {
      while (!received.includes(needle)) {
        const chunk = await (reader as ReadableStreamDefaultReader<Uint8Array>).read();
        if (chunk.done) break;
        received += decoder.decode(chunk.value);
      }
    };

    await readUntil('first boot');
    const newFile = path.join(profilesDir, NEW_RPT);
    fs.writeFileSync(newFile, 'second boot\n');
    fs.utimesSync(newFile, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
    await readUntil('second boot');

    expect(received).toContain('event: log.rotated');
    expect(received).toContain(`"previousFile":"${OLD_RPT}"`);
    expect(received).toContain(`"name":"${NEW_RPT}"`);
    expect(received).toContain('second boot');
  });

  it('keeps waiting while the profiles folder turns unusable, then follows the first RPT', async () => {
    fs.rmSync(profilesDir, { recursive: true, force: true });
    const token = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const res = await fetch(
      `http://127.0.0.1:${port}/api/v1/servers/${SERVER_ID}/logs/rpt/stream`,
      {
        headers: { authorization: `Bearer ${token}` },
      },
    );
    expect(res.status).toBe(200);
    reader = (res.body as ReadableStream<Uint8Array>).getReader();

    // A file in place of the folder cannot be resolved; the follower must keep polling, not die.
    fs.writeFileSync(profilesDir, 'not a folder');
    await new Promise(resolve => setTimeout(resolve, 600));
    fs.rmSync(profilesDir);
    fs.mkdirSync(profilesDir);
    fs.writeFileSync(path.join(profilesDir, OLD_RPT), 'recovered\n');

    const decoder = new TextDecoder();
    let received = '';
    while (!received.includes('recovered')) {
      const chunk = await reader.read();
      if (chunk.done) break;
      received += decoder.decode(chunk.value);
    }
    expect(received).toContain('recovered');
  });
});
