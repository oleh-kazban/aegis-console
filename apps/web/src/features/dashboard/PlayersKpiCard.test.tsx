import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerQueryDto, ServerStatus } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { renderWithQueryClient, serverSummary } from '../maintenance/__fixtures__/servers';

import { PlayersKpiCard } from './PlayersKpiCard';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: { ...actual.apiClient, servers: { ...actual.apiClient.servers, getQuery: vi.fn() } },
  };
});

const info = {
  name: 'Namalsk',
  map: 'namalsk',
  players: 12,
  maxPlayers: 60,
  bots: 0,
  version: '1.26',
  passwordProtected: false,
  vac: true,
  keywords: '',
  rttMs: 3,
};

function renderCard(status: ServerStatus, answer?: ServerQueryDto | Error) {
  if (answer instanceof Error) {
    vi.mocked(apiClient.servers.getQuery).mockRejectedValue(answer);
  } else if (answer) {
    vi.mocked(apiClient.servers.getQuery).mockResolvedValue(answer);
  }
  renderWithQueryClient(<PlayersKpiCard server={serverSummary({ status })} />);
}

describe('PlayersKpiCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error');
  });

  it('shows players and the maximum from the live answer', async () => {
    renderCard('running', { available: true, info, queriedAt: '2026-12-12T10:00:00.000Z' });

    expect(await screen.findByText('12 / 60')).toBeInTheDocument();
    expect(screen.getByText('Players')).toBeInTheDocument();
  });

  it.each([
    ['timeout', 'Server does not answer'],
    ['unreachable', 'Query port is unreachable'],
    ['bad-response', 'Unexpected answer from the server'],
  ] as const)('says why there is no number when the reason is %s', async (reason, text) => {
    renderCard('running', { available: false, reason });

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows the same text, without an error toast, when the request itself fails', async () => {
    renderCard('running', new Error('network'));

    expect(await screen.findByText('Query port is unreachable')).toBeInTheDocument();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['stopped', 'Server is not running'],
    ['failed', 'Server is not running'],
    ['stopping', 'Server is not running'],
    ['starting', 'Server is starting'],
  ] as const)('does not ask the server while it is %s', async (status, text) => {
    renderCard(status);

    expect(screen.getByText(text)).toBeInTheDocument();
    await waitFor(() => expect(apiClient.servers.getQuery).not.toHaveBeenCalled());
  });
});
