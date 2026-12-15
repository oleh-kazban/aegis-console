import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';

import { MAX_LOG_STREAMS_PER_SESSION, MAX_LOG_STREAMS_TOTAL } from './server-logs.stream';

const SERVER_ID = '55555555-5555-4555-a555-555555555555';

describe('live log stream limits (AC-1, AC-4)', () => {
  let installDir: string;
  let dbi: DatabaseInstance;
  let app: FastifyInstance;
  let url: string;
  let readers: ReadableStreamDefaultReader<Uint8Array>[];

  beforeEach(async () => {
    installDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-logs-limit-'));
    fs.mkdirSync(path.join(installDir, 'profiles'), { recursive: true });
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
    const origin = await app.listen({ host: '127.0.0.1', port: 0 });
    url = `${origin}/api/v1/servers/${SERVER_ID}/logs/rpt/stream`;
    readers = [];
  });

  afterEach(async () => {
    await Promise.all(readers.map(r => r.cancel().catch(() => undefined)));
    await app.close();
    dbi.close();
    fs.rmSync(installDir, { recursive: true, force: true });
  });

  const open = (token: string) => fetch(url, { headers: { authorization: `Bearer ${token}` } });

  /** Opens a stream that must succeed and waits for its first bytes. */
  const openOk = async (token: string) => {
    const res = await open(token);
    expect(res.status).toBe(200);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    readers.push(reader);
    await reader.read();
    return reader;
  };

  it('allows five streams per session and answers the sixth with 429', async () => {
    const { accessToken } = signSession(app, { sub: 'admin-id', role: 'admin' });
    for (let i = 0; i < MAX_LOG_STREAMS_PER_SESSION; i += 1) await openOk(accessToken);

    const res = await open(accessToken);

    expect(res.status).toBe(429);
    expect((await res.json()).errorCode).toBe('SERVER_LOG_STREAM_LIMIT');
  });

  it('counts each session on its own', async () => {
    const first = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    const second = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    for (let i = 0; i < MAX_LOG_STREAMS_PER_SESSION; i += 1) await openOk(first);

    expect(await openOk(second)).toBeDefined();
  });

  it('frees a slot when a stream closes', async () => {
    const { accessToken } = signSession(app, { sub: 'admin-id', role: 'admin' });
    const opened = [];
    for (let i = 0; i < MAX_LOG_STREAMS_PER_SESSION; i += 1) opened.push(await openOk(accessToken));
    expect((await open(accessToken)).status).toBe(429);

    await opened[0]?.cancel();
    let status = 429;
    for (let attempt = 0; attempt < 50 && status === 429; attempt += 1) {
      const res = await open(accessToken);
      status = res.status;
      if (status === 200) readers.push((res.body as ReadableStream<Uint8Array>).getReader());
      else await new Promise(resolve => setTimeout(resolve, 20));
    }

    expect(status).toBe(200);
  });

  it('allows twenty streams in total across sessions', async () => {
    const sessions = MAX_LOG_STREAMS_TOTAL / MAX_LOG_STREAMS_PER_SESSION;
    for (let s = 0; s < sessions; s += 1) {
      const { accessToken } = signSession(app, { sub: 'admin-id', role: 'admin' });
      for (let i = 0; i < MAX_LOG_STREAMS_PER_SESSION; i += 1) await openOk(accessToken);
    }

    const extra = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    const res = await open(extra);

    expect(res.status).toBe(429);
    expect((await res.json()).errorCode).toBe('SERVER_LOG_STREAM_LIMIT');
  });

  /** Opens a stream until it stops answering 429 (a released slot can take a moment to show). */
  const openWhenFree = async (token: string) => {
    let res = await open(token);
    for (let attempt = 0; attempt < 50 && res.status === 429; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 20));
      res = await open(token);
    }
    return res;
  };

  it('does not leak a slot when clients drop while the request is still being resolved', async () => {
    const { accessToken } = signSession(app, { sub: 'admin-id', role: 'admin' });
    const withFile = `${url}?file=DayZServer_x64_1.RPT`;

    for (let i = 0; i < MAX_LOG_STREAMS_PER_SESSION + 1; i += 1) {
      const controller = new AbortController();
      const request = fetch(withFile, {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: controller.signal,
      }).catch(() => undefined);
      await new Promise(resolve => setImmediate(resolve));
      controller.abort();
      await request;
    }

    const res = await openWhenFree(accessToken);
    expect(res.status).toBe(200);
    readers.push((res.body as ReadableStream<Uint8Array>).getReader());
  });

  it('releases the slot when opening the stream throws', async () => {
    const { accessToken } = signSession(app, { sub: 'admin-id', role: 'admin' });
    const track = vi.spyOn(app.sseHub, 'track').mockImplementation(() => {
      throw new Error('track failed');
    });

    for (let i = 0; i < MAX_LOG_STREAMS_PER_SESSION + 1; i += 1) {
      // The reply is already hijacked when the failure happens, so the client sees the headers.
      const res = await open(accessToken);
      readers.push((res.body as ReadableStream<Uint8Array>).getReader());
    }
    track.mockRestore();

    const res = await open(accessToken);
    expect(res.status).toBe(200);
    readers.push((res.body as ReadableStream<Uint8Array>).getReader());
  });
});
