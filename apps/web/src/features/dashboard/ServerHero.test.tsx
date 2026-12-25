import type { ReactNode } from 'react';

import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerDetailDto } from '@aegis/api-contracts';
import { notifyError } from '@aegis/web/core';

import {
  renderWithQueryClient,
  serverDetail,
  serverSummary,
} from '../maintenance/__fixtures__/servers';

import { ServerHero } from './ServerHero';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  // Keeps `client`: the listed modules' web parts bind it through `@aegis/module-api/web`.
  return { ...actual, apiClient: { ...actual.apiClient, servers: { get: vi.fn() } } };
});

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return { ...actual, notifyError: vi.fn() };
});

vi.mock('@tanstack/react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  };
});

function renderHero(overrides: Partial<ServerDetailDto> = {}) {
  vi.mocked(apiClient.servers.get).mockResolvedValue(serverDetail(overrides));
  renderWithQueryClient(<ServerHero server={serverSummary({ status: 'running' })} />);
}

function setClipboard(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: writeText && { writeText },
  });
}

describe('ServerHero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows name, status, ports, address and uptime since start', async () => {
    renderHero({
      publicAddress: 'play.example.com',
      runtime: { pid: 42, startedAt: new Date(Date.now() - 8_040_000).toISOString() },
    });

    expect(screen.getByRole('heading', { name: 'Namalsk' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Running');
    expect(screen.getByText('2302')).toBeInTheDocument();
    expect(screen.getByText('27016')).toBeInTheDocument();
    expect(await screen.findByText('play.example.com:2302')).toBeInTheDocument();
    expect(await screen.findByText('2h 14m')).toBeInTheDocument();
  });

  it.each(['running', 'starting', 'stopping', 'failed'] as const)(
    'breathes the status dot while %s',
    status => {
      vi.mocked(apiClient.servers.get).mockResolvedValue(serverDetail());
      renderWithQueryClient(<ServerHero server={serverSummary({ status })} />);
      expect(document.querySelector('.animate-ping')).toHaveClass('motion-reduce:animate-none');
    },
  );

  it('keeps the status dot static while stopped', () => {
    vi.mocked(apiClient.servers.get).mockResolvedValue(serverDetail());
    renderWithQueryClient(<ServerHero server={serverSummary({ status: 'stopped' })} />);
    expect(document.querySelector('.animate-ping')).toBeNull();
  });

  it('shows no uptime without a process and links to settings without an address', async () => {
    renderHero();

    expect(await screen.findByRole('link', { name: 'Add a public address' })).toHaveAttribute(
      'href',
      '/settings/server',
    );
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy address' })).not.toBeInTheDocument();
  });

  it('copies the address with the game port', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    renderHero({ publicAddress: '203.0.113.7' });

    fireEvent.click(await screen.findByRole('button', { name: 'Copy address' }));

    expect(writeText).toHaveBeenCalledWith('203.0.113.7:2302');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('shows the address in a toast when the browser has no clipboard', async () => {
    setClipboard(undefined);
    renderHero({ publicAddress: '203.0.113.7' });

    fireEvent.click(await screen.findByRole('button', { name: 'Copy address' }));

    await vi.waitFor(() =>
      expect(notifyError).toHaveBeenCalledWith('Could not copy the address', '203.0.113.7:2302'),
    );
  });
});
