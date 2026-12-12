import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerStatus, ServerTelemetrySampleDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { renderWithQueryClient, serverSummary } from '../maintenance/__fixtures__/servers';

import { TelemetryKpiCards } from './TelemetryKpiCards';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: { ...actual.apiClient.servers, getTelemetry: vi.fn() },
    },
  };
});

const GIB = 1024 ** 3;

const sample = (
  at: string,
  overrides: Partial<ServerTelemetrySampleDto['process']> = {},
): ServerTelemetrySampleDto => ({
  at,
  process: { cpuPercent: 12.34, memoryBytes: 4.2 * GIB, ...overrides },
  host: {
    cpuPercent: 40,
    memoryTotalBytes: 32 * GIB,
    memoryUsedBytes: 20.1 * GIB,
    diskFreeBytes: null,
    diskTotalBytes: null,
  },
});

function renderCards(
  status: ServerStatus,
  answer?: { samples: ServerTelemetrySampleDto[] } | Error,
) {
  if (answer instanceof Error) {
    vi.mocked(apiClient.servers.getTelemetry).mockRejectedValue(answer);
  } else if (answer) {
    vi.mocked(apiClient.servers.getTelemetry).mockResolvedValue(answer);
  }
  renderWithQueryClient(<TelemetryKpiCards server={serverSummary({ status })} />);
}

describe('TelemetryKpiCards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error');
  });

  it('shows the latest server and host CPU and memory', async () => {
    renderCards('running', {
      samples: [sample('2026-12-12T10:00:00.000Z'), sample('2026-12-12T10:00:05.000Z')],
    });

    expect(await screen.findByText('12.3')).toBeInTheDocument();
    expect(screen.getByText('Server CPU')).toBeInTheDocument();
    expect(screen.getByText('4.2')).toBeInTheDocument();
    expect(screen.getByText('Server memory')).toBeInTheDocument();
    expect(screen.getByText('40.0')).toBeInTheDocument();
    expect(screen.getByText('Host CPU')).toBeInTheDocument();
    expect(screen.getByText('62.8')).toBeInTheDocument();
    expect(screen.getByText('20.1 of 32.0 GB')).toBeInTheDocument();
    expect(screen.getByText('Host memory')).toBeInTheDocument();
  });

  it('says "Measuring" for a CPU share that needs a second sample, but shows the memory', async () => {
    renderCards('running', {
      samples: [
        {
          ...sample('2026-12-12T10:00:00.000Z'),
          host: { ...sample('x').host, cpuPercent: null },
          process: { cpuPercent: null, memoryBytes: 4.2 * GIB },
        },
      ],
    });

    expect(await screen.findByText('4.2')).toBeInTheDocument();
    expect(screen.getAllByText('Measuring')).toHaveLength(2);
  });

  it('asks for the first reading while a running server has no sample yet', async () => {
    renderCards('running', { samples: [] });

    expect(await screen.findAllByText('Waiting for the first reading')).toHaveLength(4);
  });

  it('shows the same state, without an error toast, when the request fails', async () => {
    renderCards('running', new Error('network'));

    expect(await screen.findAllByText('Readings are unavailable')).toHaveLength(4);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it.each(['stopped', 'failed'] as const)(
    'says the server is not running but keeps the host numbers live while it is %s',
    async status => {
      const stoppedSample = { ...sample('2026-12-12T10:00:05.000Z'), process: null };
      renderCards(status, { samples: [stoppedSample] });

      expect(await screen.findByText('40.0')).toBeInTheDocument();
      expect(screen.getByText('62.8')).toBeInTheDocument();
      expect(screen.getAllByText('Server is not running')).toHaveLength(2);
      expect(screen.queryByText('12.3')).not.toBeInTheDocument();
    },
  );

  it('does not show the last readings of the process once the server is stopped', async () => {
    renderCards('stopped', { samples: [sample('2026-12-12T10:00:00.000Z')] });

    expect(await screen.findByText('40.0')).toBeInTheDocument();
    expect(screen.getAllByText('Server is not running')).toHaveLength(2);
    expect(screen.queryByText('4.2')).not.toBeInTheDocument();
  });
});
