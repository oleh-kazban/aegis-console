import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  serverAdmEventsResponseSchema,
  serverLogAlertsResponseSchema,
  serverLogSummaryResponseSchema,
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

describe('GET /servers/:id/logs/:kind/summary (Tier 2)', () => {
  it('returns deduplicated issues and boot/crash diagnostics, or empty summary when no file exists', async () => {
    const empty = await getTail(`/api/v1/servers/${SERVER_ID}/logs/rpt/summary`);
    expect(empty.statusCode).toBe(200);
    expect(serverLogSummaryResponseSchema.parse(empty.json())).toEqual({
      kind: 'rpt',
      file: null,
      errorCount: 0,
      warningCount: 0,
      issues: [],
      diagnostics: [],
      truncated: false,
      scannedBytes: 0,
    });

    writeRpt(
      [
        '10:00:00 ERROR: Cannot load texture 101',
        '10:00:01 ERROR: Cannot load texture 202',
        '10:00:02 Can\'t compile "World" script module!',
      ].join('\n') + '\n',
      RPT,
    );

    const res = await getTail(`/api/v1/servers/${SERVER_ID}/logs/rpt/summary`);
    expect(res.statusCode).toBe(200);
    const parsed = serverLogSummaryResponseSchema.parse(res.json());
    expect(parsed.errorCount).toBe(2);
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.issues[0]?.count).toBe(2);
    expect(parsed.diagnostics.map(d => d.code)).toEqual(['script_compile_error']);
  });
});

describe('GET /servers/:id/logs/adm/events (Tier 2)', () => {
  it('returns parsed ADM events newest-first with type and player filtering, or empty when absent', async () => {
    const empty = await getTail(`/api/v1/servers/${SERVER_ID}/logs/adm/events`);
    expect(empty.statusCode).toBe(200);
    expect(serverAdmEventsResponseSchema.parse(empty.json())).toEqual({
      file: null,
      events: [],
      truncated: false,
      scannedBytes: 0,
    });

    const admName = 'DayZServer_x64_2026-11-17.ADM';
    writeRpt(
      [
        '19:00:01 | Player "Alice" is connected (id=uidA=)',
        '19:01:00 | Player "Alice" (id=uidA= pos=<1, 2, 3>)',
        '19:02:00 | Player "Alice" (DEAD) (id=uidA= pos=<1, 2, 3>) killed by Player "Bob" (id=uidB= pos=<4, 5, 6>) with M4A1 from 50.0 meters',
      ].join('\n') + '\n',
      admName,
    );

    const res = await getTail(`/api/v1/servers/${SERVER_ID}/logs/adm/events?types=kill&player=bob`);
    expect(res.statusCode).toBe(200);
    const parsed = serverAdmEventsResponseSchema.parse(res.json());
    expect(parsed.file?.name).toBe(admName);
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0]).toMatchObject({
      type: 'kill',
      lineNumber: 3,
      weapon: 'M4A1',
      distance: 50,
    });
  });
});

describe('GET /servers/:id/logs/incident-export (Tier 2)', () => {
  it('streams a redacted incident snapshot attachment', async () => {
    writeRpt('10:00:00 player ip=198.51.100.9 password=mysecret\n', RPT);
    writeRpt('10:00:01 SCRIPT (E): crash\n', 'script_2026-11-17.log');

    const res = await getTail(`/api/v1/servers/${SERVER_ID}/logs/incident-export`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="incident-logs-target-/,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('[REDACTED_IP]');
    expect(res.body).toContain('password=[REDACTED]');
    expect(res.body).not.toContain('198.51.100.9');
    expect(res.body).not.toContain('mysecret');
  });
});

describe('GET & DELETE /servers/:id/logs/alerts (Tier 3)', () => {
  it('returns recent monitor alerts and clears them on DELETE', async () => {
    const initial = await getTail(`/api/v1/servers/${SERVER_ID}/logs/alerts`);
    expect(initial.statusCode).toBe(200);
    expect(serverLogAlertsResponseSchema.parse(initial.json())).toEqual({ alerts: [] });

    db.db.update(servers).set({ status: 'running' }).where(eq(servers.id, SERVER_ID)).run();
    const rpt = writeRpt('10:00:00 boot\n', RPT);
    await app.logMonitor.tick();
    fs.appendFileSync(rpt, '10:01:00 Unhandled exception: Access Violation\n');
    await app.logMonitor.tick();

    const populated = await getTail(`/api/v1/servers/${SERVER_ID}/logs/alerts`);
    expect(populated.statusCode).toBe(200);
    const parsed = serverLogAlertsResponseSchema.parse(populated.json());
    expect(parsed.alerts).toHaveLength(1);
    expect(parsed.alerts[0]?.diagnosticCode).toBe('native_crash');

    const cleared = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${SERVER_ID}/logs/alerts`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(cleared.statusCode).toBe(200);
    expect(serverLogAlertsResponseSchema.parse(cleared.json())).toEqual({ alerts: [] });
  });
});
