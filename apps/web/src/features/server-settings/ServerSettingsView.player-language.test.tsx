import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { serverDetail, serverSummary } from '../maintenance/__fixtures__/servers';

import { ServerSettingsView } from './ServerSettingsView';

const summary = serverSummary({ status: 'running' });
const detail = serverDetail({ status: 'running' });

vi.mock('./components/server-config/ServerConfigCard', () => ({ ServerConfigCard: () => null }));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: () => null,
}));

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: () => ({
    servers: [summary],
    activeServer: summary,
    activeServerId: summary.id,
    setActiveServerId: vi.fn(),
    isLoading: false,
    error: null,
  }),
}));

const languageSelect = () => screen.getByRole('combobox', { name: 'Player message language' });

describe('ServerSettingsView player message language (DSM-00364)', () => {
  beforeEach(() => {
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(apiClient.servers, 'get').mockResolvedValue(detail);
    vi.spyOn(apiClient.servers, 'update').mockResolvedValue({
      ...detail,
      playerMessageLanguage: 'uk-UA',
    });
    vi.spyOn(apiClient.servers, 'getLaunchCommand').mockReturnValue(new Promise(() => undefined));
    vi.spyOn(apiClient.servers, 'validatePaths').mockReturnValue(new Promise(() => undefined));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('changes the language of a running server and saves it', async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ServerSettingsView />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(languageSelect()).toHaveTextContent('English'));
    expect(languageSelect()).toBeEnabled();

    fireEvent.click(languageSelect());
    fireEvent.click(screen.getByRole('option', { name: 'Українська' }));
    expect(languageSelect()).toHaveTextContent('Українська');
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));

    await waitFor(() =>
      expect(apiClient.servers.update).toHaveBeenCalledWith(
        summary.id,
        expect.objectContaining({ playerMessageLanguage: 'uk-UA' }),
      ),
    );
  });
});
