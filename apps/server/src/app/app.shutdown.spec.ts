import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { realtimeTicketResponseSchema } from '@aegis/api-contracts';

import { signSession } from '../__fixtures__/session-token';
import { loadEnv } from '../config/env';
import { endSteamCmdProcesses } from '../services/steam/steamcmd-signin';
import { BackgroundTaskRegistry } from '../services/tasks/task-registry.service';

import { buildApp } from './app';

vi.mock('../services/steam/steamcmd-signin', async importOriginal => {
  const actual = await importOriginal<typeof import('../services/steam/steamcmd-signin')>();
  return { ...actual, endSteamCmdProcesses: vi.fn(actual.endSteamCmdProcesses) };
});

describe('app.close with an open event stream (AC-6)', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-shutdown-'));
  const client = new AbortController();

  afterEach(() => {
    client.abort();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('ends the stream and finishes closing', async () => {
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-0123456789-abcdef',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: dataDir,
      }),
    });
    await app.ready();
    const { accessToken } = signSession(app);
    const issued = await app.inject({
      method: 'POST',
      url: '/api/v1/realtime/ticket',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const { ticket } = realtimeTicketResponseSchema.parse(issued.json());
    const base = await app.listen({ port: 0, host: '127.0.0.1' });
    const response = await fetch(`${base}/api/v1/realtime/sse?ticket=${ticket}`, {
      signal: client.signal,
    });
    expect(response.status).toBe(200);
    // Resolves only when the server ends the response.
    const body = response.text();
    // The abort after a failure must not add an unhandled rejection to it.
    body.catch(() => undefined);

    let deadline: NodeJS.Timeout | undefined;
    const outcome = await Promise.race([
      app.close().then(() => 'closed'),
      new Promise(resolve => {
        deadline = setTimeout(resolve, 3_000, 'still waiting for the stream');
      }),
    ]);
    clearTimeout(deadline);

    expect(outcome).toBe('closed');
    await expect(body).resolves.toContain(': connected');
    app.closeDb();
  });
});

describe('app.close with SteamCMD running (DSM-00274 AC-10)', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-shutdown-steamcmd-'));

  afterEach(() => rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }));

  it('does not finish closing before SteamCMD has ended', async () => {
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-0123456789-abcdef',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: dataDir,
      }),
      skipLifecycleReconcile: true,
    });
    await app.ready();
    let ended = () => {};
    const called = vi.fn();
    vi.mocked(endSteamCmdProcesses).mockImplementationOnce(() => {
      called();
      return new Promise<void>(resolve => {
        ended = resolve;
      });
    });
    let closed = false;

    const closing = app.close().then(() => {
      closed = true;
    });
    await vi.waitFor(() => expect(called).toHaveBeenCalled());
    await new Promise(resolve => setImmediate(resolve));

    expect(closed).toBe(false);
    ended();
    await closing;
    app.closeDb();
  });

  it('ends SteamCMD while a request is still waiting for it (CR-2)', async () => {
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-0123456789-abcdef',
        LOG_LEVEL: 'silent',
        DSM_DATA_DIR: dataDir,
      }),
      skipLifecycleReconcile: true,
    });
    let release = () => {};
    const steamCmd = new Promise<void>(resolve => {
      release = resolve;
    });
    const started = vi.fn();
    // Stands for a sign-in check: the request ends only when SteamCMD does.
    app.get('/held-for-steamcmd', async () => {
      started();
      await steamCmd;
      return 'done';
    });
    const base = await app.listen({ port: 0, host: '127.0.0.1' });
    const tasksClosed = vi.spyOn(BackgroundTaskRegistry.prototype, 'close');
    vi.mocked(endSteamCmdProcesses).mockClear();
    vi.mocked(endSteamCmdProcesses).mockImplementationOnce(async () => release());
    const body = fetch(`${base}/held-for-steamcmd`).then(response => response.text());
    body.catch(() => undefined);
    await vi.waitFor(() => expect(started).toHaveBeenCalled());

    let deadline: NodeJS.Timeout | undefined;
    const closing = app.close();
    const outcome = await Promise.race([
      closing.then(() => 'closed'),
      new Promise(resolve => {
        deadline = setTimeout(resolve, 3_000, 'still waiting for the request');
      }),
    ]);
    clearTimeout(deadline);
    release();
    await closing;

    expect(outcome).toBe('closed');
    await expect(body).resolves.toBe('done');
    expect(endSteamCmdProcesses).toHaveBeenCalledTimes(1);
    // Cancelled first, so a running task does not end as failed.
    expect(tasksClosed.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(endSteamCmdProcesses).mock.invocationCallOrder[0] ?? 0,
    );
    app.closeDb();
  });
});
