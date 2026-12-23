import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { SteamCmdHealthDto } from '@aegis/api-contracts';
import { useNotificationStore } from '@aegis/web/core';

import { SteamHealthBanner } from './SteamHealthBanner';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));

const DISMISS_KEY = 'aegis.steamcmd-health-banner.dismissed';

const HEALTH_BROKEN: SteamCmdHealthDto = {
  status: 'not_found',
  configuredPath: null,
  resolvedPath: null,
  workshopPathConfigured: false,
  reason: null,
  checkedAt: '2026-12-20T10:00:00.000Z',
};

function renderBanner() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SteamHealthBanner />
    </QueryClientProvider>,
  );
}

describe('SteamHealthBanner', () => {
  beforeEach(() => {
    useNotificationStore.setState({ notifications: [] });
    vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue(HEALTH_BROKEN);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing without a query client', () => {
    const { container } = render(<SteamHealthBanner />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when SteamCMD is ready', async () => {
    vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue({ ...HEALTH_BROKEN, status: 'ready' });

    renderBanner();

    await waitFor(() => expect(apiClient.steam.getHealth).toHaveBeenCalled());
    expect(screen.queryByText('SteamCMD Unavailable')).not.toBeInTheDocument();
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  });

  it('warns with the status label and records a bell notification', async () => {
    renderBanner();

    expect(await screen.findByText('SteamCMD Unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Not found/)).toBeInTheDocument();
    const [item] = useNotificationStore.getState().notifications;
    expect(item).toMatchObject({
      id: 'steamcmd-startup-health',
      severity: 'warning',
      title: 'SteamCMD Unavailable',
      description: 'Not found',
    });
  });

  it('prefers the server reason over the status label', async () => {
    vi.spyOn(apiClient.steam, 'getHealth').mockResolvedValue({
      ...HEALTH_BROKEN,
      reason: 'steamcmd.exe is missing',
    });

    renderBanner();

    expect(await screen.findByText(/steamcmd\.exe is missing/)).toBeInTheDocument();
    expect(useNotificationStore.getState().notifications[0].description).toBe(
      'steamcmd.exe is missing',
    );
  });

  it('opens the Steam settings from the configure button', async () => {
    const user = userEvent.setup();
    renderBanner();

    await user.click(await screen.findByRole('button', { name: 'Configure Steam' }));

    expect(navigate).toHaveBeenCalledWith({ to: '/settings/steam' });
  });

  it('hides after dismiss and remembers it for the session', async () => {
    const user = userEvent.setup();
    renderBanner();

    await user.click(await screen.findByRole('button', { name: 'Dismiss SteamCMD warning' }));

    expect(screen.queryByText('SteamCMD Unavailable')).not.toBeInTheDocument();
    expect(sessionStorage.getItem(DISMISS_KEY)).toBe('1');
  });

  it('stays hidden when it was dismissed earlier in the session', async () => {
    sessionStorage.setItem(DISMISS_KEY, '1');

    renderBanner();

    await waitFor(() => expect(apiClient.steam.getHealth).toHaveBeenCalled());
    expect(screen.queryByText('SteamCMD Unavailable')).not.toBeInTheDocument();
  });

  it('still shows the banner when session storage cannot be read', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    renderBanner();

    expect(await screen.findByText('SteamCMD Unavailable')).toBeInTheDocument();
  });

  it('still hides on dismiss when session storage cannot be written', async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderBanner();

    await user.click(await screen.findByRole('button', { name: 'Dismiss SteamCMD warning' }));

    expect(screen.queryByText('SteamCMD Unavailable')).not.toBeInTheDocument();
  });
});
