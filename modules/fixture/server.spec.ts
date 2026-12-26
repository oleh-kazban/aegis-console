import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createModuleTestApp, type ModuleTestApp } from '@aegis/module-api/server/testing';

import { createFixtureApi } from './web/api';
import { manifest } from './manifest';
import * as part from './server';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const BASE = '/api/v1/modules/fixture';
const MIB = 1024 * 1024;

// A second module whose addon no server has, so its map layer is inactive.
const layered = {
  manifest: {
    id: 'layered',
    name: { 'en-US': 'Layered', 'uk-UA': 'Layered' },
    requires: { addons: ['absent.pbo'] },
    mapLayerIds: ['layered-zones'],
  },
};

let kit: ModuleTestApp;

beforeEach(async () => {
  kit = await createModuleTestApp({ manifest, part }, layered);
});

afterEach(() => kit.close());

const folder = () => path.join(kit.dataDir, 'modules', 'fixture');

type Request = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  role?: string | null;
  payload?: string | Buffer | object;
  type?: string;
};

const call = (url: string, { method = 'GET', role = 'admin', payload, type }: Request = {}) =>
  kit.app.inject({
    method,
    url,
    payload,
    headers: {
      ...(role ? kit.authHeader(role) : {}),
      ...(type ? { 'content-type': type } : {}),
    },
  });

const upload = (payload: Buffer, role?: string | null) =>
  call(`${BASE}/items/upload`, {
    method: 'POST',
    role,
    payload,
    type: 'application/octet-stream',
  });

describe('appliance routes', () => {
  it.each(['root', 'admin'])('answer %s with no server registered', async role => {
    const res = await call(`${BASE}/items`, { role });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ count: 0, ids: [] });
    expect(existsSync(folder())).toBe(false);
  });

  it.each([
    [null, 401],
    ['viewer', 403],
  ])('answer role %s with %i and store nothing', async (role, status) => {
    const res = await upload(Buffer.from('x'), role);

    expect(res.statusCode).toBe(status);
    expect(existsSync(folder())).toBe(false);
  });

  it('are absent from a build without the module', async () => {
    const without = await createModuleTestApp();

    const res = await without.app.inject({
      url: `${BASE}/items`,
      headers: without.authHeader(),
    });
    await without.close();

    expect(res.statusCode).toBe(404);
  });

  it('keep the items in the module data folder', async () => {
    const added = await call(`${BASE}/items`, { method: 'POST' });

    expect(added.statusCode).toBe(201);
    expect(added.json().count).toBe(1);
    await expect(readdir(folder())).resolves.toEqual(added.json().ids);
  });

  it('take a binary upload above the default body limit and give it back', async () => {
    const content = Buffer.alloc(MIB + MIB / 2, 7);

    const res = await upload(content);
    const file = await call(`${BASE}/items/${res.json().ids[0]}/file`);

    expect(res.statusCode).toBe(201);
    expect(file.statusCode).toBe(200);
    expect(file.rawPayload.equals(content)).toBe(true);
  });

  it('refuse an upload above their own limit', async () => {
    const res = await upload(Buffer.alloc(2 * MIB + 1));

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(existsSync(folder())).toBe(false);
  });

  it('leave the body limit and content types of core routes as they were', async () => {
    const large = await call('/api/v1/servers', {
      method: 'POST',
      payload: { name: 'x'.repeat(MIB + MIB / 2) },
    });
    const binary = await call('/api/v1/servers', {
      method: 'POST',
      payload: Buffer.from('x'),
      type: 'application/octet-stream',
    });

    // The core error handler maps a parser limit (413, 415) to 500; a 400 would mean parsing.
    expect([413, 500]).toContain(large.statusCode);
    expect([415, 500]).toContain(binary.statusCode);
  });

  it('delete an item for an admin only', async () => {
    const id = (await upload(Buffer.from('x'))).json().ids[0];

    const denied = await call(`${BASE}/items/${id}`, { method: 'DELETE', role: 'viewer' });
    const done = await call(`${BASE}/items/${id}`, { method: 'DELETE' });

    expect(denied.statusCode).toBe(403);
    expect(done.statusCode).toBe(204);
    expect((await call(`${BASE}/items`)).json().count).toBe(0);
  });

  it.each([
    ['GET', `items/${randomUUID()}/file`],
    ['GET', 'items/..%2F..%2Fdatabase/file'],
    ['DELETE', `items/${randomUUID()}`],
    ['DELETE', 'items/not-a-uuid'],
  ] as const)('answer %s %s as an unknown item', async (method, url) => {
    const res = await call(`${BASE}/${url}`, { method });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ errorCode: 'FIXTURE_ACTION_FAILED', statusCode: 404 });
  });
});

describe('module errors', () => {
  it('use the standard body for a module code', async () => {
    const res = await call(`${BASE}/fail`, { method: 'POST' });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      errorCode: 'FIXTURE_ACTION_FAILED',
      message: expect.any(String),
    });
  });

  it.each(['taken', 'TAKEN'])('refuse the name %s as taken', async name => {
    const res = await call(`${BASE}/name`, { method: 'PUT', payload: { name } });

    expect(res.statusCode).toBe(409);
    expect(res.json().errorCode).toBe('FIXTURE_NAME_TAKEN');
  });

  it('refuse an empty name without field errors', async () => {
    const res = await call(`${BASE}/name`, { method: 'PUT', payload: { name: '' } });

    expect(res.statusCode).toBe(400);
    expect(res.json().errorCode).toBe('VALIDATION_FAILED');
    expect(res.json().fieldErrors).toBeUndefined();
  });

  it('accept a free name', async () => {
    const res = await call(`${BASE}/name`, { method: 'PUT', payload: { name: 'Free' } });

    expect(res.json()).toEqual({ name: 'Free' });
  });
});

describe('the server route', () => {
  const summary = `/api/v1/servers/${SERVER_ID}/modules/fixture/summary`;

  it('reads the server table, the inactive layers and an ADM line', async () => {
    kit.addServer(SERVER_ID);

    const res = await call(summary);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      serverName: 'Server 1111',
      inactiveLayerIds: ['layered-zones'],
      admEvent: { type: 'connect', player: { name: 'Fixture' } },
    });
  });

  it('answers 404 MODULE_UNAVAILABLE while the module is Off', async () => {
    kit.addServer(SERVER_ID);
    await call(`/api/v1/servers/${SERVER_ID}/modules/fixture`, {
      method: 'PUT',
      payload: { state: 'off' },
    });

    const res = await call(summary);

    expect(res.statusCode).toBe(404);
    expect(res.json().errorCode).toBe('MODULE_UNAVAILABLE');
  });
});

describe('the module client', () => {
  it('calls only routes that the server registers', () => {
    expect(kit.unregisteredClientCalls(createFixtureApi)).toEqual([]);
  });

  it('is told about a call that no route answers', () => {
    expect(
      kit.unregisteredClientCalls(client => ({
        ghost: () => client.get(`${BASE}/ghost`, undefined as never),
      })),
    ).toEqual([`client.ghost: GET ${BASE}/ghost`]);
  });
});
