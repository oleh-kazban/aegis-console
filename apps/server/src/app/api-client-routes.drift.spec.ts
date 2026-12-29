import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The drift check compares the client with the server, so it reads both (R-GRD-6).
// eslint-disable-next-line @nx/enforce-module-boundaries -- test-only: compares client calls with server routes
import * as apiClient from '@aegis/api-client';

import { loadEnv } from '../config/env';

import {
  type EndpointFactory,
  normalise,
  recordClientCalls,
  unregisteredCalls,
} from './__fixtures__/client-routes';
import { buildApp } from './app';

// R-GRD-6, TD-11 (docs-internal/product/guardrails.md): every method and path the API client calls must be
// a route the Fastify server registers. The client side is recorded by running every
// create*Endpoint factory against a fake HttpClient; the server side is recorded by an onRoute
// hook while the real app (with its real prefixes) starts. Path params on both sides become
// `:param`, and the query string is dropped.

const endpointFactories = Object.fromEntries(
  Object.entries(apiClient).filter(
    ([name, value]) => /^create\w+Endpoint$/.test(name) && typeof value === 'function',
  ),
) as Record<string, EndpointFactory>;

describe('R-GRD-6: API client calls match server routes', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'aegis-drift-data-'));
  const config = loadEnv({
    PORT: '5000',
    SESSION_SECRET: 'test-session-secret-0123456789-abcdef',
    LOG_LEVEL: 'silent',
    DSM_DATA_DIR: dataDir,
  });
  const serverRoutes = new Set<string>();

  beforeAll(async () => {
    const app = buildApp({ config, skipLifecycleReconcile: true });
    app.addHook('onRoute', route => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) serverRoutes.add(normalise(method, route.url));
    });
    await app.ready();
    await app.close();
    app.closeDb();
  });

  afterAll(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('records the server routes with their registration prefixes', () => {
    expect(serverRoutes).toContain('GET /api/v1/servers/:param');
    expect(serverRoutes).toContain('POST /api/v1/realtime/ticket');
  });

  it('records one request for every function of every endpoint factory', () => {
    const { calls } = recordClientCalls(endpointFactories);

    expect(Object.keys(endpointFactories).length).toBeGreaterThanOrEqual(10);
    expect([...calls].filter(([, list]) => list.length === 0).map(([name]) => name)).toEqual([]);
  });

  it('finds no client call that the server does not register', () => {
    const { calls } = recordClientCalls(endpointFactories);

    expect(unregisteredCalls(calls, serverRoutes)).toEqual([]);
  });

  it('reports a client path that the server does not register', () => {
    const fake: EndpointFactory = client => ({
      ghost: (id: string) =>
        (client as unknown as { get: (url: string) => unknown }).get(`/api/v1/ghosts/${id}`),
    });
    const { calls } = recordClientCalls({ createFakeEndpoint: fake });

    expect(unregisteredCalls(calls, serverRoutes)).toEqual([
      'createFakeEndpoint.ghost: GET /api/v1/ghosts/:param',
    ]);
  });

  it('reports a registered path called with a method the server does not register', () => {
    const fake: EndpointFactory = client => ({
      wrong: (id: string) =>
        (client as unknown as { put: (url: string) => unknown }).put(`/api/v1/servers/${id}/start`),
    });
    const { calls } = recordClientCalls({ createFakeEndpoint: fake });

    expect(unregisteredCalls(calls, serverRoutes)).toEqual([
      'createFakeEndpoint.wrong: PUT /api/v1/servers/:param/start',
    ]);
  });

  it('matches a template param and ignores the query string', () => {
    const fake: EndpointFactory = client => ({
      byId: (id: string) =>
        (client as unknown as { get: (url: string) => unknown }).get(
          `/api/v1/servers/${id}?view=full`,
        ),
    });
    const { calls } = recordClientCalls({ createFakeEndpoint: fake });

    expect(unregisteredCalls(calls, serverRoutes)).toEqual([]);
  });
});
