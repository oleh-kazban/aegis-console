import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The drift check compares the client with the server, so it reads both (R-GRD-6).
// eslint-disable-next-line @nx/enforce-module-boundaries -- test-only: compares client calls with server routes
import * as apiClient from '@aegis/api-client';

import { loadEnv } from '../config/env';

import { buildApp } from './app';

// R-GRD-6, TD-11 (docs/product/guardrails.md): every method and path the API client calls must be
// a route the Fastify server registers. The client side is recorded by running every
// create*Endpoint factory against a fake HttpClient; the server side is recorded by an onRoute
// hook while the real app (with its real prefixes) starts. Path params on both sides become
// `:param`, and the query string is dropped.

type EndpointFactory = (client: never) => Record<string, unknown>;

const PARAM = 'P4R4M';
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

function normalise(method: string, url: string): string {
  const pathOnly = url
    .split('?')[0]
    .split(PARAM)
    .join(':param')
    .replace(/:[^/]+/g, ':param');
  const trimmed = pathOnly.length > 1 ? pathOnly.replace(/\/$/, '') : pathOnly;
  return `${method.toUpperCase()} ${trimmed}`;
}

/** Calls every function of every factory with placeholder arguments and records the requests. */
function recordClientCalls(factories: Record<string, EndpointFactory>): {
  calls: Map<string, string[]>;
} {
  const calls = new Map<string, string[]>();
  for (const [factoryName, factory] of Object.entries(factories)) {
    let current: string[] = [];
    const fakeClient = {
      ...Object.fromEntries(
        HTTP_METHODS.map(method => [
          method,
          (url: string) => {
            current.push(normalise(method, url));
            return Promise.resolve(undefined);
          },
        ]),
      ),
      // Downloads and the SSE stream URL are plain GET requests.
      getBlob: (url: string) => {
        current.push(normalise('get', url));
        return Promise.resolve({ blob: new Blob(), contentDisposition: null });
      },
      postBinary: (url: string) => {
        current.push(normalise('post', url));
        return Promise.resolve(undefined);
      },
      buildUrl: (url: string) => {
        current.push(normalise('get', url));
        return url;
      },
    };
    const endpoint = factory(fakeClient as never);
    for (const [name, fn] of Object.entries(endpoint)) {
      if (typeof fn !== 'function') continue;
      current = [];
      void (fn as (...args: string[]) => unknown)(PARAM, PARAM, PARAM, PARAM);
      calls.set(`${factoryName}.${name}`, current);
    }
  }
  return { calls };
}

/** `name: call` for every client call the server does not register. */
function unregisteredCalls(calls: Map<string, string[]>, routes: Set<string>): string[] {
  return [...calls].flatMap(([name, list]) =>
    list.filter(call => !routes.has(call)).map(call => `${name}: ${call}`),
  );
}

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
