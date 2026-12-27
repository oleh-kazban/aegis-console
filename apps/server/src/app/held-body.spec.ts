import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { request as httpRequest } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase, users } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { insertUser } from '../__fixtures__/users';
import { loadEnv } from '../config/env';

import { buildApp } from './app';

// A real socket: inject reads the whole body before the request starts.
describe('a request whose body is still being sent (NFR-1)', () => {
  let app: FastifyInstance;
  let dbi: DatabaseInstance;
  let port: number;
  let rootToken: string;
  let adminId: string;
  let adminToken: string;
  /** Resolves once the held request is past its `onRequest` checks. */
  let checked: Promise<void>;

  beforeEach(async () => {
    dbi = initDatabase({ dbPath: ':memory:' });
    app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
    });
    checked = new Promise(resolve => {
      app.addHook('preParsing', async request => {
        if (request.method === 'PATCH' && request.url === '/api/v1/profile') resolve();
      });
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    port = (app.server.address() as { port: number }).port;
    rootToken = signSession(app, { role: 'root' }).accessToken;
    adminId = insertUser(dbi).id;
    adminToken = signSession(app, { sub: adminId }).accessToken;
  });

  afterEach(async () => {
    await app.close();
    dbi.close();
  });

  /** Sends the headers and half the body; `finish` sends the rest and resolves with the answer. */
  const holdProfileUpdate = async () => {
    const body = JSON.stringify({ displayName: 'Late Write' });
    const req = httpRequest({
      host: '127.0.0.1',
      port,
      method: 'PATCH',
      path: '/api/v1/profile',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
        connection: 'close',
      },
    });
    const answer = new Promise<number>((resolve, reject) => {
      req.on('response', res => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
    });
    req.write(body.slice(0, 5));
    await checked;
    return {
      finish: () => {
        req.end(body.slice(5));
        return answer;
      },
    };
  };
  const asRoot = async (method: 'POST' | 'PATCH', path: string, payload?: object) => {
    const res = await app.inject({
      method,
      url: `/api/v1/operators/${adminId}${path}`,
      headers: { authorization: `Bearer ${rootToken}` },
      payload,
    });
    expect(res.statusCode).toBeLessThan(300);
  };
  const displayName = () =>
    dbi.db.select().from(users).where(eq(users.id, adminId)).get()?.displayName;

  it('succeeds when nothing changes meanwhile', async () => {
    const held = await holdProfileUpdate();

    expect(await held.finish()).toBe(200);
    expect(displayName()).toBe('Late Write');
  });

  it.each([
    { name: 'revokes the sessions', act: () => asRoot('POST', '/revoke-sessions'), status: 401 },
    {
      name: 'disables the account',
      act: () => asRoot('PATCH', '', { disabled: true }),
      status: 401,
    },
    {
      name: 'sets a temporary password flag',
      act: async () => {
        dbi.db.update(users).set({ mustChangePassword: true }).where(eq(users.id, adminId)).run();
      },
      status: 403,
    },
  ])('is refused when root $name, and writes nothing', async ({ act, status }) => {
    const held = await holdProfileUpdate();

    await act();

    expect(await held.finish()).toBe(status);
    expect(displayName()).toBeNull();
  });
});
