import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  serverLogFilesResponseSchema,
  serverLogSearchResponseSchema,
  serverLogTailSchema,
} from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

const SERVER_ID = '55555555-5555-4555-a555-555555555555';
const RPT = 'DayZServer_x64_2026-11-17_10-00-00.RPT';

let installDir: string;
let profilesDir: string;
let db: DatabaseInstance;
let app: FastifyInstance;
let token: string;

beforeEach(async () => {
  installDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-logs-route-'));
  profilesDir = path.join(installDir, 'profiles');
  db = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  db.db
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
    db,
    processManager: new FakeProcessManager(),
  });
  await app.ready();
  token = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
});

afterEach(async () => {
  await app.close();
  db.close();
  fs.rmSync(installDir, { recursive: true, force: true });
});

const writeRpt = (content: string, name = RPT) => {
  fs.mkdirSync(profilesDir, { recursive: true });
  const file = path.join(profilesDir, name);
  fs.writeFileSync(file, content);
  return file;
};
const getTail = (url = `/api/v1/servers/${SERVER_ID}/logs/rpt`, auth = true) =>
  app.inject({
    method: 'GET',
    url,
    headers: auth ? { authorization: `Bearer ${token}` } : {},
  });

describe('GET /servers/:id/logs/rpt (DSM-00206)', () => {
  it('returns the tail of the newest RPT with line numbers', async () => {
    writeRpt('older\n', 'DayZServer_x64_2026-11-16_10-00-00.RPT');
    fs.utimesSync(
      path.join(profilesDir, 'DayZServer_x64_2026-11-16_10-00-00.RPT'),
      new Date(1_000_000),
      new Date(1_000_000),
    );
    writeRpt('10:00:00 Starting\n10:00:01 Mission read\n10:00:02 part');

    const response = await getTail();

    expect(response.statusCode).toBe(200);
    const tail = serverLogTailSchema.parse(response.json());
    expect(tail).toMatchObject({
      kind: 'rpt',
      file: { name: RPT, size: 53 },
      lines: ['10:00:00 Starting', '10:00:01 Mission read'],
      offset: 40,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 2,
      live: false,
    });
  });

  it('reports live for an active server and an empty tail without logs', async () => {
    db.db.update(servers).set({ status: 'running' }).where(eq(servers.id, SERVER_ID)).run();
    expect((await getTail()).json()).toEqual({
      kind: 'rpt',
      file: null,
      lines: [],
      offset: 0,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 0,
      live: true,
    });
  });

  it('rejects an unknown kind, an unknown server, a bad profile path and no auth', async () => {
    expect((await getTail(`/api/v1/servers/${SERVER_ID}/logs/unknown`)).statusCode).toBe(400);
    expect(
      (await getTail('/api/v1/servers/66666666-6666-4666-a666-666666666666/logs/rpt')).statusCode,
    ).toBe(404);
    expect((await getTail(undefined, false)).statusCode).toBe(401);

    db.db.update(servers).set({ profilePath: '../outside' }).where(eq(servers.id, SERVER_ID)).run();
    const escaped = await getTail();
    expect(escaped.statusCode).toBe(400);
    expect(escaped.json().errorCode).toBe('CONFIG_PATH_INVALID');
  });

  it('reads a specific historical file with live=false while the server is running', async () => {
    db.db.update(servers).set({ status: 'running' }).where(eq(servers.id, SERVER_ID)).run();
    const older = 'DayZServer_x64_2026-11-16_10-00-00.RPT';
    writeRpt('older line 1\nolder line 2\n', older);
    fs.utimesSync(path.join(profilesDir, older), new Date(1_000_000), new Date(1_000_000));
    writeRpt('newer line\n', RPT);

    const historical = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/rpt?file=${encodeURIComponent(older)}`,
    );
    expect(historical.statusCode).toBe(200);
    expect(serverLogTailSchema.parse(historical.json())).toMatchObject({
      kind: 'rpt',
      file: { name: older },
      lines: ['older line 1', 'older line 2'],
      live: false,
    });

    const active = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/rpt?file=${encodeURIComponent(RPT)}`,
    );
    expect(active.statusCode).toBe(200);
    expect(serverLogTailSchema.parse(active.json())).toMatchObject({
      file: { name: RPT },
      live: true,
    });
  });

  it('rejects traversal, cross-kind, and missing ?file= on tail', async () => {
    writeRpt('adm line\n', 'DayZServer_x64_2026-11-17.ADM');

    const traversal = await getTail(`/api/v1/servers/${SERVER_ID}/logs/rpt?file=../escape.RPT`);
    expect(traversal.statusCode).toBe(400);
    expect(traversal.json().errorCode).toBe('SERVER_LOG_FILE_INVALID');

    const crossKind = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/rpt?file=DayZServer_x64_2026-11-17.ADM`,
    );
    expect(crossKind.statusCode).toBe(400);
    expect(crossKind.json().errorCode).toBe('SERVER_LOG_FILE_INVALID');

    const missing = await getTail(`/api/v1/servers/${SERVER_ID}/logs/rpt?file=missing.RPT`);
    expect(missing.statusCode).toBe(404);
    expect(missing.json().errorCode).toBe('SERVER_LOG_NOT_FOUND');
  });
});

describe('GET /servers/:id/logs/:kind/files (DSM-00117)', () => {
  it('lists files newest-first per kind and marks activeFile only while running', async () => {
    const olderRpt = 'DayZServer_x64_2026-11-16_10-00-00.RPT';
    writeRpt('old\n', olderRpt);
    fs.utimesSync(path.join(profilesDir, olderRpt), new Date(1_000_000), new Date(1_000_000));
    writeRpt('new\n', RPT);
    writeRpt('adm\n', 'DayZServer_x64_2026-11-17.ADM');
    writeRpt('script\n', 'script_2026-11-17_10-00-00.log');
    writeRpt('crash\n', 'crash_2026-11-17_10-00-00.log');

    const stoppedRpt = await getTail(`/api/v1/servers/${SERVER_ID}/logs/rpt/files`);
    expect(stoppedRpt.statusCode).toBe(200);
    expect(serverLogFilesResponseSchema.parse(stoppedRpt.json())).toMatchObject({
      kind: 'rpt',
      activeFile: null,
      files: [{ name: RPT }, { name: olderRpt }],
    });

    db.db.update(servers).set({ status: 'running' }).where(eq(servers.id, SERVER_ID)).run();
    const runningRpt = await getTail(`/api/v1/servers/${SERVER_ID}/logs/rpt/files`);
    expect(serverLogFilesResponseSchema.parse(runningRpt.json()).activeFile).toBe(RPT);

    const adm = await getTail(`/api/v1/servers/${SERVER_ID}/logs/adm/files`);
    expect(serverLogFilesResponseSchema.parse(adm.json()).files.map(f => f.name)).toEqual([
      'DayZServer_x64_2026-11-17.ADM',
    ]);

    const script = await getTail(`/api/v1/servers/${SERVER_ID}/logs/script/files`);
    expect(serverLogFilesResponseSchema.parse(script.json()).files.map(f => f.name)).toEqual([
      'script_2026-11-17_10-00-00.log',
    ]);

    const crash = await getTail(`/api/v1/servers/${SERVER_ID}/logs/crash/files`);
    expect(serverLogFilesResponseSchema.parse(crash.json()).files.map(f => f.name)).toEqual([
      'crash_2026-11-17_10-00-00.log',
    ]);
  });
});

describe('GET /servers/:id/logs/:kind/download (DSM-00211)', () => {
  it('streams the newest or requested file as an attachment', async () => {
    const older = 'script_2026-11-16_10-00-00.log';
    const newer = 'script_2026-11-17_10-00-00.log';
    writeRpt('older script body\n', older);
    fs.utimesSync(path.join(profilesDir, older), new Date(1_000_000), new Date(1_000_000));
    writeRpt('newest script body\n', newer);

    const latest = await getTail(`/api/v1/servers/${SERVER_ID}/logs/script/download`);
    expect(latest.statusCode).toBe(200);
    expect(latest.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(latest.headers['content-disposition']).toBe(`attachment; filename="${newer}"`);
    expect(latest.headers['cache-control']).toBe('no-store');
    expect(latest.headers['x-content-type-options']).toBe('nosniff');
    expect(latest.body).toBe('newest script body\n');

    const historical = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/script/download?file=${encodeURIComponent(older)}`,
    );
    expect(historical.statusCode).toBe(200);
    expect(historical.headers['content-disposition']).toBe(`attachment; filename="${older}"`);
    expect(historical.body).toBe('older script body\n');
  });

  it('returns 404 when no file exists and 400 for invalid or cross-kind file names', async () => {
    const empty = await getTail(`/api/v1/servers/${SERVER_ID}/logs/crash/download`);
    expect(empty.statusCode).toBe(404);
    expect(empty.json().errorCode).toBe('SERVER_LOG_NOT_FOUND');

    writeRpt('rpt\n', RPT);
    const crossKind = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/crash/download?file=${encodeURIComponent(RPT)}`,
    );
    expect(crossKind.statusCode).toBe(400);
    expect(crossKind.json().errorCode).toBe('SERVER_LOG_FILE_INVALID');
  });
});

describe('GET /servers/:id/logs/:kind/search (DSM-00117)', () => {
  it('searches the newest or selected file by text, regex, severity, and context', async () => {
    const scriptName = 'script_2026-11-17_10-00-00.log';
    writeRpt(
      [
        '10:00:00 SCRIPT    (I): init',
        '10:00:01 SCRIPT    (E): NULL pointer in AliceMod',
        "Class:      'PlayerBase'",
        '10:00:02 SCRIPT    (W): slow tick',
        '10:00:03 SCRIPT    (I): Alice connected',
      ].join('\n') + '\n',
      scriptName,
    );

    const textRes = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/script/search?q=alice&context=1`,
    );
    expect(textRes.statusCode).toBe(200);
    const parsed = serverLogSearchResponseSchema.parse(textRes.json());
    expect(parsed.matchCount).toBe(2);
    expect(parsed.file?.name).toBe(scriptName);
    expect(parsed.matches.filter(m => m.isMatch).map(m => m.lineNumber)).toEqual([2, 5]);

    const severityOnly = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/script/search?severity=error`,
    );
    expect(severityOnly.statusCode).toBe(200);
    expect(
      serverLogSearchResponseSchema.parse(severityOnly.json()).matches.map(m => m.lineNumber),
    ).toEqual([2, 3]);
  });

  it('returns empty matches when no log file exists and 400 on invalid regex', async () => {
    const empty = await getTail(`/api/v1/servers/${SERVER_ID}/logs/adm/search?q=killed`);
    expect(empty.statusCode).toBe(200);
    expect(serverLogSearchResponseSchema.parse(empty.json())).toEqual({
      kind: 'adm',
      file: null,
      matches: [],
      matchCount: 0,
      truncated: false,
      scannedBytes: 0,
    });

    writeRpt('10:00:00 hello\n', RPT);
    const badRegex = await getTail(
      `/api/v1/servers/${SERVER_ID}/logs/rpt/search?q=${encodeURIComponent('[bad')}&mode=regex`,
    );
    expect(badRegex.statusCode).toBe(400);
    expect(badRegex.json().errorCode).toBe('SERVER_LOG_SEARCH_REGEX_INVALID');
  });
});
