// `@aegis/module-api/web/testing`: what a module's web tests need from core.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

import type { ModuleManifest } from '@aegis/module-api';
import { showToast } from '@aegis/ui';

import { i18n } from '../../core/i18n/i18n';
import type { ModuleWeb } from '../../core/modules/module-web';
import { registerWebModules } from '../../core/modules/register-modules';
import { useActiveServer } from '../../core/server/useActiveServer';

import '../../../test-setup';

export type ModuleTestServer = { id: string; name: string };

export type RenderModulePageOptions = {
  /** The active server; `null` for none. */
  server?: ModuleTestServer | null;
  /** Answers a request by method and path (with query); `undefined` answers 404. */
  api?: (
    method: string,
    url: string,
    init: RequestInit,
  ) => Response | Promise<Response> | undefined;
  language?: 'en-US' | 'uk-UA';
};

const DEFAULT_SERVER = { id: '11111111-1111-4111-8111-111111111111', name: 'Test server' };

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await i18n.changeLanguage('en-US');
});

const summary = ({ id, name }: ModuleTestServer) => ({
  id,
  name,
  description: null,
  status: 'stopped',
  gamePort: 2302,
  queryPort: 27016,
  rconPort: 2310,
  isDefault: true,
  lastExit: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

function stubFetch(server: ModuleTestServer | null, api: RenderModulePageOptions['api']) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const { pathname, search } = new URL(String(input), 'http://localhost');
    const method = init.method ?? 'GET';
    if (method === 'GET' && pathname === '/api/v1/servers') {
      return Response.json(server ? [summary(server)] : []);
    }
    const aborted = new Promise<never>((_resolve, reject) => {
      const fail = () => reject(new DOMException('The request was aborted.', 'AbortError'));
      if (init.signal?.aborted) fail();
      init.signal?.addEventListener('abort', fail);
    });
    const answer = api?.(method, pathname + search, init);
    return Promise.race([
      aborted,
      Promise.resolve(answer ?? Response.json({ message: 'Not stubbed' }, { status: 404 })),
    ]);
  });
}

/** Renders one page of a module at its address, with the real active server and HTTP client. */
export async function renderModulePage(
  module: { manifest: ModuleManifest; part?: ModuleWeb },
  pageId: string,
  { server = DEFAULT_SERVER, api, language = 'en-US' }: RenderModulePageOptions = {},
) {
  const page = module.part?.pages?.find(candidate => candidate.id === pageId);
  if (!page) throw new Error(`Module "${module.manifest.id}" has no page "${pageId}".`);
  const { Component } = page;

  registerWebModules([module]);
  await i18n.changeLanguage(language);
  stubFetch(server, api);
  const toast = {
    success: vi.spyOn(showToast, 'success').mockImplementation(() => ''),
    error: vi.spyOn(showToast, 'error').mockImplementation(() => ''),
  };

  function Host() {
    const { activeServer, isLoading } = useActiveServer();
    if (isLoading) return null;
    return <Component key={activeServer?.id} serverId={activeServer?.id ?? null} />;
  }

  const root = createRootRoute();
  const history = createMemoryHistory({
    initialEntries: [`/modules/${module.manifest.id}/${pageId}`],
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/modules/$moduleId/$pageId',
        component: Host,
      }),
      createRoute({ getParentRoute: () => root, path: '/settings/server', component: () => null }),
    ]),
    history,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );

  return { ...view, history, queryClient, toast };
}
