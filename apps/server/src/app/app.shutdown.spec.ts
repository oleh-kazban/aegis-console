import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { realtimeTicketResponseSchema } from '@aegis/api-contracts';

import { signSession } from '../__fixtures__/session-token';
import { loadEnv } from '../config/env';

import { buildApp } from './app';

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
