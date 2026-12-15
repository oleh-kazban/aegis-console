import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { realtimeTicketResponseSchema } from '@aegis/api-contracts';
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
describe('GET /servers/:id/logs/rpt/stream (DSM-00206)', () => {
  let base: string;

  beforeEach(async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address() as { port: number };
    base = `http://127.0.0.1:${address.port}/api/v1/servers/${SERVER_ID}/logs/rpt/stream`;
  });

  /** Reads SSE events until `until` is satisfied, then disconnects. */
  async function collect(
    url: string,
    init: RequestInit,
    act: () => void,
    until: (events: { event: string; data: { lines: string[]; offset: number } }[]) => boolean,
  ) {
    const controller = new AbortController();
    const response = await fetch(url, { ...init, signal: controller.signal });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const events: { event: string; data: { lines: string[]; offset: number } }[] = [];
    const decoder = new TextDecoder();
    let buffer = '';
    act();
    const deadline = setTimeout(() => controller.abort(), 5_000);
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        let index;
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (event && data) {
            events.push({ event, data: JSON.parse(data) });
          }
        }
        if (until(events)) {
          break;
        }
      }
    } catch {
      // aborted
    } finally {
      clearTimeout(deadline);
      controller.abort();
    }
    return events;
  }

  it('streams lines appended after the offset, authorised by a single-use ticket', async () => {
    const file = writeRpt('loaded\n');
    const issued = await app.inject({
      method: 'POST',
      url: '/api/v1/realtime/ticket',
      headers: { authorization: `Bearer ${token}` },
    });
    const { ticket } = realtimeTicketResponseSchema.parse(issued.json());

    const events = await collect(
      `${base}?ticket=${encodeURIComponent(ticket)}&file=${RPT}&from=7`,
      {},
      () => fs.appendFileSync(file, 'live 1\nlive 2\n'),
      received => received.flatMap(e => e.data.lines).length >= 2,
    );

    expect(events.map(e => e.event)).toEqual(['log.lines']);
    expect(events[0].data).toEqual({ file: RPT, lines: ['live 1', 'live 2'], offset: 21 });
  });

  it('waits for the first RPT when none exists yet (Authorization header)', async () => {
    const events = await collect(
      base,
      { headers: { authorization: `Bearer ${token}` } },
      () => setTimeout(() => writeRpt('first line\n'), 300),
      received => received.length >= 1,
    );
    expect(events[0].data).toMatchObject({ file: RPT, lines: ['first line'], offset: 11 });
  });

  it('validates the file name, the offset and that the file exists', async () => {
    writeRpt('x\n');
    const headers = { authorization: `Bearer ${token}` };
    const invalid = await fetch(`${base}?file=${encodeURIComponent('../x.RPT')}`, { headers });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).errorCode).toBe('SERVER_LOG_FILE_INVALID');

    const missing = await fetch(`${base}?file=gone.RPT`, { headers });
    expect(missing.status).toBe(404);
    expect((await missing.json()).errorCode).toBe('SERVER_LOG_NOT_FOUND');

    const badOffset = await fetch(`${base}?from=-1`, { headers });
    expect(badOffset.status).toBe(400);
    expect((await badOffset.json()).errorCode).toBe('VALIDATION_FAILED');

    const unknownKind = await fetch(base.replace('/logs/rpt/', '/logs/unknown/'), { headers });
    expect(unknownKind.status).toBe(400);

    const noTicket = await fetch(`${base}?ticket=nope`);
    expect(noTicket.status).toBe(401);
    expect((await noTicket.json()).errorCode).toBe('AUTH_SSE_TICKET_INVALID');
  });

  it('reports a missing file even before the profiles directory exists', async () => {
    const missing = await fetch(`${base}?file=gone.RPT`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(missing.status).toBe(404);
  });
});

describe('setup role is denied on the log routes (role model)', () => {
  const snapshotUrl = () => `/api/v1/servers/${SERVER_ID}/logs/rpt`;
  const streamUrl = () => `/api/v1/servers/${SERVER_ID}/logs/rpt/stream`;

  it('returns 403 for a setup token on the snapshot', async () => {
    const setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    const response = await app.inject({
      method: 'GET',
      url: snapshotUrl(),
      headers: { authorization: `Bearer ${setupToken}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
  });

  it('returns 403 for a setup token on the stream via the header', async () => {
    const setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    const response = await app.inject({
      method: 'GET',
      url: streamUrl(),
      headers: { authorization: `Bearer ${setupToken}` },
    });

    expect(response.statusCode).toBe(403);
  });

  it('returns 403 for a ticket stored with role setup on the stream', async () => {
    const { sid, userId } = signSession(app, { role: 'setup' });
    const { ticket } = app.sseTickets.issue({ sub: userId, role: 'setup', sid });

    const response = await app.inject({
      method: 'GET',
      url: `${streamUrl()}?ticket=${encodeURIComponent(ticket)}`,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
  });

  it('returns 403 for a setup token on /files and /download', async () => {
    const setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    const files = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/rpt/files`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(files.statusCode).toBe(403);

    const download = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/rpt/download`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(download.statusCode).toBe(403);

    const search = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/rpt/search?q=error`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(search.statusCode).toBe(403);

    const summary = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/rpt/summary`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(summary.statusCode).toBe(403);

    const admEvents = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/adm/events`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(admEvents.statusCode).toBe(403);

    const incident = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/incident-export`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(incident.statusCode).toBe(403);

    const alerts = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/alerts`,
      headers: { authorization: `Bearer ${setupToken}` },
    });
    expect(alerts.statusCode).toBe(403);
  });
});
