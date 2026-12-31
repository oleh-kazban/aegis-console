import { eq } from 'drizzle-orm';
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
const UNKNOWN_ID = '66666666-6666-4666-a666-666666666666';

let installDir: string;
let db: DatabaseInstance;
let app: FastifyInstance;
let token: string;

beforeEach(async () => {
  installDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-logs-errors-'));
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

const get = (url: string) =>
  app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });

const base = (id: string) => `/api/v1/servers/${id}/logs`;

/** Every log endpoint that takes a server id, with the id placed in the URL. */
const endpoints: [string, (id: string) => string][] = [
  ['incident-export', id => `${base(id)}/incident-export`],
  ['alerts', id => `${base(id)}/alerts`],
  ['files', id => `${base(id)}/rpt/files`],
  ['tail', id => `${base(id)}/rpt`],
  ['download', id => `${base(id)}/rpt/download`],
  ['search', id => `${base(id)}/rpt/search?q=x`],
  ['summary', id => `${base(id)}/rpt/summary`],
  ['adm events', id => `${base(id)}/adm/events`],
  ['stream', id => `${base(id)}/rpt/stream`],
];

describe('log routes answer 404 for an unknown server (AC-4)', () => {
  it.each(endpoints)('%s', async (_name, url) => {
    // The stream route needs a ticket or bearer; a bearer token is accepted there too.
    const res = await get(url(UNKNOWN_ID));

    expect(res.statusCode).toBe(404);
  });

  it('refuses to clear the alerts of an unknown server', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `${base(UNKNOWN_ID)}/alerts`,
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(404);
  });
});

describe('log routes refuse a profile path outside the install folder (AC-4)', () => {
  beforeEach(() => {
    db.db.update(servers).set({ profilePath: '../outside' }).where(eq(servers.id, SERVER_ID)).run();
  });

  it.each(endpoints.filter(([name]) => name !== 'alerts'))('%s', async (_name, url) => {
    const res = await get(url(SERVER_ID));

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      errorCode: 'CONFIG_PATH_INVALID',
      params: { reason: 'profilePathInvalid' },
    });
  });
});

describe('log routes validate ?file= on every file endpoint (AC-1, AC-4)', () => {
  const fileEndpoints: [string, string][] = [
    ['tail', `${base(SERVER_ID)}/rpt?`],
    ['download', `${base(SERVER_ID)}/rpt/download?`],
    ['search', `${base(SERVER_ID)}/rpt/search?q=x&`],
    ['summary', `${base(SERVER_ID)}/rpt/summary?`],
    ['stream', `${base(SERVER_ID)}/rpt/stream?`],
  ];

  it.each(fileEndpoints)('%s rejects a traversal name', async (_name, prefix) => {
    const res = await get(`${prefix}file=..%2Fescape.RPT`);

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe('SERVER_LOG_FILE_INVALID');
  });

  it.each(fileEndpoints)('%s answers 404 for a file that does not exist', async (_name, prefix) => {
    const res = await get(`${prefix}file=missing.RPT`);

    expect(res.statusCode).toBe(404);
    expect(res.json().errorCode).toBe('SERVER_LOG_NOT_FOUND');
  });

  it.each(fileEndpoints.filter(([name]) => name !== 'stream'))(
    '%s rejects an empty file name',
    async (_name, prefix) => {
      const res = await get(`${prefix}file=`);

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('VALIDATION_FAILED');
    },
  );

  it('adm events reject a traversal name and a missing file', async () => {
    const traversal = await get(`${base(SERVER_ID)}/adm/events?file=..%2Fx.ADM`);
    const missing = await get(`${base(SERVER_ID)}/adm/events?file=missing.ADM`);

    expect(traversal.json().errorCode).toBe('SERVER_LOG_FILE_INVALID');
    expect(missing.json().errorCode).toBe('SERVER_LOG_NOT_FOUND');
  });
});

describe('log routes validate their query (AC-2)', () => {
  it('search rejects an empty query without a severity filter', async () => {
    const res = await get(`${base(SERVER_ID)}/rpt/search`);

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe('VALIDATION_FAILED');
  });

  it('adm events reject an unknown event type', async () => {
    const res = await get(`${base(SERVER_ID)}/adm/events?types=bogus`);

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe('VALIDATION_FAILED');
  });
});
