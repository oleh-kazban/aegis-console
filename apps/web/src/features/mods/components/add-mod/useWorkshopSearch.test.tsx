import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  MOD_LOAD_TARGET,
  type ServerModDto,
  WORKSHOP_SEARCH_MAX_PAGE,
  type WorkshopResolvedItemDto,
  type WorkshopSearchResponseDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useWorkshopSearch } from './useWorkshopSearch';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: { ...actual.apiClient.mods, searchWorkshop: vi.fn(), batchAdd: vi.fn() },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';

const make = (workshopId: string, name: string): WorkshopResolvedItemDto => ({
  workshopId,
  name,
  suggestedFolderName: `@${name}`,
  shortDescription: null,
  previewUrl: null,
  sizeBytes: 1024,
  remoteUpdatedAt: null,
});

const cf = make('1559212036', 'CF');
const cot = make('1564026768', 'COT');

const resultOf = (total: number, page = 1): WorkshopSearchResponseDto => ({
  items: [cf, cot],
  total,
  page,
  pageSize: 10,
});

describe('useWorkshopSearch', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
  });

  const setup = (installed = new Set<string>()) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(
      () =>
        useWorkshopSearch({
          serverId: SERVER_ID,
          installedWorkshopIds: installed,
          loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER,
          onClose,
        }),
      { wrapper },
    );
  };

  const search = async (
    result: ReturnType<typeof setup>['result'],
    response: WorkshopSearchResponseDto,
    targetPage = 1,
  ) => {
    vi.mocked(apiClient.mods.searchWorkshop).mockResolvedValueOnce(response);
    act(() => result.current.handleSearch(targetPage));
    await waitFor(() => expect(result.current.searchResult).not.toBeNull());
  };

  it('starts empty on page 1 with a page size of 10 and one page', () => {
    const { result } = setup();

    expect(result.current.query).toBe('');
    expect(result.current.page).toBe(1);
    expect(result.current.pageSize).toBe(10);
    expect(result.current.searchResult).toBeNull();
    expect(result.current.totalPages).toBe(1);
    expect(result.current.missingApiKey).toBe(false);
  });

  it('searches with the trimmed query, target page and page size', async () => {
    const { result } = setup();
    act(() => result.current.setQuery('  CF  '));

    await search(result, resultOf(2, 3), 3);

    expect(apiClient.mods.searchWorkshop).toHaveBeenCalledWith({ q: 'CF', page: 3, pageSize: 10 });
    expect(result.current.page).toBe(3);
  });

  it('resets the selection when a search succeeds', async () => {
    const { result } = setup();
    await search(result, resultOf(2));
    act(() => result.current.toggleItem(cf.workshopId));
    expect(result.current.selectedItems).toHaveLength(1);

    vi.mocked(apiClient.mods.searchWorkshop).mockResolvedValueOnce(resultOf(2, 2));
    act(() => result.current.handleSearch(2));
    await waitFor(() => expect(result.current.page).toBe(2));

    expect(result.current.selectedIds.size).toBe(0);
  });

  it.each([
    [0, 1],
    [10, 1],
    [11, 2],
    [95, 10],
    [10_000_000, WORKSHOP_SEARCH_MAX_PAGE],
  ])('computes totalPages for %i results as %i', async (total, pages) => {
    const { result } = setup();

    await search(result, resultOf(total));

    expect(result.current.totalPages).toBe(pages);
  });

  it('selects items by toggle and excludes installed ones from selectedItems', async () => {
    const { result } = setup(new Set([cot.workshopId]));
    await search(result, resultOf(2));

    act(() => result.current.toggleItem(cf.workshopId));
    act(() => result.current.toggleItem(cot.workshopId));

    expect(result.current.selectedItems.map(i => i.name)).toEqual(['CF']);
  });

  it('flags a missing Steam Web API key, clears the result and raises no toast', async () => {
    const { result } = setup();
    await search(result, resultOf(2));

    vi.mocked(apiClient.mods.searchWorkshop).mockRejectedValueOnce(
      new ApiError('Bad', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'STEAM_WEB_API_KEY_REQUIRED',
        message: 'Key required',
      }),
    );
    act(() => result.current.handleSearch(1));

    await waitFor(() => expect(result.current.missingApiKey).toBe(true));
    expect(result.current.searchResult).toBeNull();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('clears the missing-key flag after a later successful search', async () => {
    vi.mocked(apiClient.mods.searchWorkshop).mockRejectedValueOnce(
      new ApiError('Bad', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'STEAM_WEB_API_KEY_REQUIRED',
        message: 'Key required',
      }),
    );
    const { result } = setup();
    act(() => result.current.handleSearch(1));
    await waitFor(() => expect(result.current.missingApiKey).toBe(true));

    await search(result, resultOf(2));

    expect(result.current.missingApiKey).toBe(false);
  });

  it('keeps the previous result and only toasts on other search failures', async () => {
    const { result } = setup();
    await search(result, resultOf(2));

    vi.mocked(apiClient.mods.searchWorkshop).mockRejectedValueOnce(new Error('boom'));
    act(() => result.current.handleSearch(2));

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.missingApiKey).toBe(false);
    expect(result.current.searchResult).not.toBeNull();
  });

  it('ignores a second search while one is in flight', async () => {
    vi.mocked(apiClient.mods.searchWorkshop).mockResolvedValue(resultOf(2));
    const { result } = setup();

    act(() => {
      result.current.handleSearch(1);
      result.current.handleSearch(1);
    });

    await waitFor(() => expect(result.current.searchResult).not.toBeNull());
    expect(apiClient.mods.searchWorkshop).toHaveBeenCalledTimes(1);
  });

  it('adds the selected items with batchAdd, toasts and closes', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{}, {}] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    const { result } = setup();
    await search(result, resultOf(2));
    act(() => result.current.toggleItem(cf.workshopId));
    act(() => result.current.toggleItem(cot.workshopId));
    act(() => result.current.setMarkAsInstalled(true));

    act(() => result.current.handleBatchAdd());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const [serverId, dto] = vi.mocked(apiClient.mods.batchAdd).mock.calls[0];
    expect(serverId).toBe(SERVER_ID);
    expect(dto.mods.map(m => [m.workshopId, m.markAsInstalled, m.loadTarget])).toEqual([
      [cf.workshopId, true, MOD_LOAD_TARGET.CLIENT_SERVER],
      [cot.workshopId, true, MOD_LOAD_TARGET.CLIENT_SERVER],
    ]);
    expect(showToast.success).toHaveBeenCalled();
  });

  it('does not add when nothing is selected', async () => {
    const { result } = setup();
    await search(result, resultOf(2));

    act(() => result.current.handleBatchAdd());

    expect(apiClient.mods.batchAdd).not.toHaveBeenCalled();
  });

  it('ignores a second add while one is in flight', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValue({
      added: [],
      skippedCount: 0,
      mods: [],
    } as never);
    const { result } = setup();
    await search(result, resultOf(2));
    act(() => result.current.toggleItem(cf.workshopId));

    act(() => {
      result.current.handleBatchAdd();
      result.current.handleBatchAdd();
    });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(apiClient.mods.batchAdd).toHaveBeenCalledTimes(1);
  });

  it('toasts and stays open when the add fails', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockRejectedValueOnce(new Error('boom'));
    const { result } = setup();
    await search(result, resultOf(2));
    act(() => result.current.toggleItem(cf.workshopId));

    act(() => result.current.handleBatchAdd());

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
  });
});
