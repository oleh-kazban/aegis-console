import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerStatus, ServerSummaryDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { useActiveServer } from '@aegis/web/core';

import { UnsavedChangesScope } from '../../../core/forms/UnsavedChangesProvider';
import { createQueryClient } from '../../../core/query/query-client';
import { createQueryErrorHandler } from '../../../core/query/query-error-handler';
import { serverSummary } from '../../maintenance/__fixtures__/servers';
import { PlayersView } from '../PlayersView';

import { list } from './players';

/** Spies on every call the page can make, and on the toasts; nothing reaches the network. */
export function mockApi() {
  const servers = apiClient.servers;
  const api = {
    broadcast: vi.spyOn(servers, 'broadcast').mockResolvedValue({ sent: true }),
    getPlayers: vi.spyOn(servers, 'getPlayers').mockResolvedValue(list()),
    kickPlayer: vi
      .spyOn(servers, 'kickPlayer')
      .mockResolvedValue({ kicked: true, slot: 0, reason: '' }),
    banPlayer: vi
      .spyOn(servers, 'banPlayer')
      .mockResolvedValue({ banned: true, slot: 0, durationMinutes: 1_440, reason: '' }),
    addBan: vi.spyOn(servers, 'addBan').mockResolvedValue({
      ban: { target: 'x', targetType: 'guid', expiresAt: null, reason: '' },
      reload: 'reloaded',
    }),
    removeBan: vi
      .spyOn(servers, 'removeBan')
      .mockResolvedValue({ removed: true, target: 'x', reload: 'reloaded' }),
    addWhitelist: vi
      .spyOn(servers, 'addWhitelistEntries')
      .mockResolvedValue({ added: [], skipped: [] }),
    removeWhitelist: vi
      .spyOn(servers, 'removeWhitelistEntry')
      .mockResolvedValue({ removed: true, playerId: 'x' }),
  };
  const toast = {
    success: vi.spyOn(showToast, 'success').mockReturnValue('toast'),
    warning: vi.spyOn(showToast, 'warning').mockReturnValue('toast'),
    info: vi.spyOn(showToast, 'info').mockReturnValue('toast'),
    error: vi.spyOn(showToast, 'error').mockReturnValue('toast'),
  };
  return { api, toast };
}

export function newClient(): QueryClient {
  const client = createQueryClient(createQueryErrorHandler());
  client.setDefaultOptions({ queries: { retry: false } });
  return client;
}

/** The test file must mock `useActiveServer` from `@aegis/web/core`. */
export function mockServers(server: ServerSummaryDto | null, extra = {}) {
  vi.mocked(useActiveServer).mockReturnValue({
    servers: server ? [server] : [],
    activeServer: server,
    activeServerId: server?.id ?? null,
    setActiveServerId: vi.fn(),
    isLoading: false,
    error: null,
    ...extra,
  });
}

export const pageTree = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <UnsavedChangesScope>
      <PlayersView />
    </UnsavedChangesScope>
  </QueryClientProvider>
);

export function renderPage(status: ServerStatus = 'running') {
  mockServers(serverSummary({ status }));
  const client = newClient();
  const view = render(pageTree(client));
  return { ...view, client };
}

export const bodyRows = () => screen.queryAllByRole('row').slice(1);
export const headers = () => screen.getAllByRole('columnheader').map(th => th.textContent);
export const names = () =>
  bodyRows().map(tr => within(tr).getAllByRole('cell')[0]?.textContent ?? '');

/** The cell under `header` in the row that shows `text`. */
export function cell(text: string, header: string): HTMLElement {
  const tr = screen.getByText(text, { selector: 'bdi' }).closest('tr') as HTMLElement;
  return within(tr).getAllByRole('cell')[headers().indexOf(header)] as HTMLElement;
}

export const searchBox = () => screen.getByRole('textbox', { name: /search players|пошук/i });
export const search = (value: string) => fireEvent.change(searchBox(), { target: { value } });
export const filterBy = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

export const menuTrigger = (name: string) =>
  screen.getByRole('button', { name: `Actions for ${name}` });
export const openMenu = (name: string) => fireEvent.click(menuTrigger(name));
export const menuItems = () => screen.queryAllByRole('menuitem').map(item => item.textContent);
export const chooseAction = (name: string, action: string) => {
  openMenu(name);
  fireEvent.click(screen.getByRole('menuitem', { name: action }));
};

/** Types into a labelled field inside `dialog`. */
export const fill = (dialog: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
export const press = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole('button', { name }));
