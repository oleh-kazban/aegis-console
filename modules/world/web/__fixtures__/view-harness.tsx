import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { useActiveServer } from '@aegis/module-api/web';
import { showToast } from '@aegis/ui';

import type {
  MapPackManifestDto,
  ServerLootMapResponseDto,
  ServerTacticalMapResponseDto,
} from '../../contracts';
import { worldApi } from '../world.queries';

import { loot, serverSummary, tactical } from './world';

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
    list: vi.spyOn(worldApi, 'list').mockResolvedValue({ maps: data.packs ?? [] }),
    tactical: vi
      .spyOn(worldApi, 'getServerTactical')
      .mockResolvedValue(data.tactical ?? tactical()),
    loot: vi.spyOn(worldApi, 'getServerLoot').mockResolvedValue(data.loot ?? loot()),
    landmarks: vi
      .spyOn(worldApi, 'getLandmarks')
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
