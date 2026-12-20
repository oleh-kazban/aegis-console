import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type {
  MapPackManifestDto,
  ServerLootMapResponseDto,
  ServerSummaryDto,
  ServerTacticalMapResponseDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { useActiveServer } from '@aegis/web/core';

import { serverSummary } from '../../maintenance/__fixtures__/servers';

import { loot, tactical } from './world';

export function mockServer(server: ServerSummaryDto | null = serverSummary(), extra = {}) {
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

export function mockWorldApi(
  data: {
    packs?: MapPackManifestDto[];
    tactical?: ServerTacticalMapResponseDto;
    loot?: ServerLootMapResponseDto;
  } = {},
) {
  return {
    list: vi.spyOn(apiClient.maps, 'list').mockResolvedValue({ maps: data.packs ?? [] }),
    tactical: vi
      .spyOn(apiClient.maps, 'getServerTactical')
      .mockResolvedValue(data.tactical ?? tactical()),
    loot: vi.spyOn(apiClient.maps, 'getServerLoot').mockResolvedValue(data.loot ?? loot()),
    landmarks: vi
      .spyOn(apiClient.maps, 'getLandmarks')
      .mockResolvedValue({ mapId: 'alpha', landmarks: [] }),
    toast: {
      success: vi.spyOn(showToast, 'success').mockReturnValue('t'),
      error: vi.spyOn(showToast, 'error').mockReturnValue('t'),
    },
  };
}

export function renderView(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
