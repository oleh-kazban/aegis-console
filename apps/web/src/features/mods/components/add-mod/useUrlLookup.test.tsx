import type { ReactNode, SubmitEvent } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  MOD_LOAD_TARGET,
  type ServerModDto,
  type WorkshopLookupResponseDto,
  type WorkshopResolvedItemDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { useUrlLookup } from './useUrlLookup';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: {
        ...actual.apiClient.mods,
        lookupWorkshop: vi.fn(),
        add: vi.fn(),
        batchAdd: vi.fn(),
      },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW = '2026-11-10T10:00:00.000Z';

const make = (workshopId: string, name: string): WorkshopResolvedItemDto => ({
  workshopId,
  name,
  suggestedFolderName: `@${name}`,
  shortDescription: null,
  previewUrl: null,
  sizeBytes: 1024,
  remoteUpdatedAt: NOW,
});

const cf = make('1559212036', 'CF');
const cot = make('1564026768', 'COT');
const vpp = make('1828439124', 'VPP');

const lookupOf = (items: WorkshopResolvedItemDto[]): WorkshopLookupResponseDto => ({
  kind: items.length > 1 ? 'collection' : 'item',
  collectionTitle: null,
  items,
  skippedCount: 0,
});

const submit = { preventDefault: vi.fn() } as unknown as SubmitEvent;

describe('useUrlLookup', () => {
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
        useUrlLookup({
          serverId: SERVER_ID,
          installedWorkshopIds: installed,
          loadTarget: MOD_LOAD_TARGET.SERVER_ONLY,
          onClose,
        }),
      { wrapper },
    );
  };

  const lookup = async (
    result: ReturnType<typeof setup>['result'],
    items: WorkshopResolvedItemDto[],
  ) => {
    vi.mocked(apiClient.mods.lookupWorkshop).mockResolvedValueOnce(lookupOf(items));
    act(() => result.current.setInput(' 1559212036 '));
    act(() => result.current.handleLookup(submit));
    await waitFor(() => expect(result.current.lookupResult).not.toBeNull());
  };

  it('starts empty with nothing selected', () => {
    const { result } = setup();

    expect(result.current.input).toBe('');
    expect(result.current.inputError).toBeUndefined();
    expect(result.current.lookupResult).toBeNull();
    expect(result.current.selectedItems).toEqual([]);
    expect(result.current.markAsInstalled).toBe(false);
  });

  it('rejects an empty input inline without calling the API, and typing clears the error', () => {
    const { result } = setup();

    act(() => result.current.handleLookup(submit));

    expect(submit.preventDefault).toHaveBeenCalled();
    expect(result.current.inputError).toBe('Enter a Steam Workshop URL or PublishedFileId.');
    expect(apiClient.mods.lookupWorkshop).not.toHaveBeenCalled();

    act(() => result.current.setInput('1'));
    expect(result.current.inputError).toBeUndefined();
  });

  it('looks up the trimmed input and preselects every item that is not installed yet', async () => {
    const { result } = setup(new Set([cot.workshopId]));

    await lookup(result, [cf, cot, vpp]);

    expect(apiClient.mods.lookupWorkshop).toHaveBeenCalledWith({ input: '1559212036' });
    expect([...result.current.selectedIds].sort()).toEqual([cf.workshopId, vpp.workshopId].sort());
    expect(result.current.selectedItems.map(i => i.name)).toEqual(['CF', 'VPP']);
  });

  it('toggles an item in and out of the selection', async () => {
    const { result } = setup();
    await lookup(result, [cf, cot]);

    act(() => result.current.toggleItem(cf.workshopId));
    expect(result.current.selectedItems.map(i => i.name)).toEqual(['COT']);

    act(() => result.current.toggleItem(cf.workshopId));
    expect(result.current.selectedItems.map(i => i.name)).toEqual(['CF', 'COT']);
  });

  it('shows an inline error and raises no toast when the input is invalid', async () => {
    vi.mocked(apiClient.mods.lookupWorkshop).mockRejectedValueOnce(
      new ApiError('Bad', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'STEAM_WORKSHOP_INVALID_INPUT',
        message: 'Invalid',
      }),
    );
    const { result } = setup();

    act(() => result.current.setInput('nonsense'));
    act(() => result.current.handleLookup(submit));

    await waitFor(() =>
      expect(result.current.inputError).toBe(
        'Enter a numeric Workshop ID or a steamcommunity.com Workshop URL.',
      ),
    );
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('raises only a toast for other lookup failures', async () => {
    vi.mocked(apiClient.mods.lookupWorkshop).mockRejectedValueOnce(new Error('boom'));
    const { result } = setup();

    act(() => result.current.setInput('1'));
    act(() => result.current.handleLookup(submit));

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.inputError).toBeUndefined();
  });

  it('adds a single selected item with apiClient.mods.add, toasts and closes', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValueOnce({ name: 'CF' } as ServerModDto);
    const { result } = setup();
    await lookup(result, [cf]);
    act(() => result.current.setMarkAsInstalled(true));

    act(() => result.current.handleAddSelected());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.add).toHaveBeenCalledWith(SERVER_ID, {
      sourceType: 'workshop',
      workshopId: cf.workshopId,
      name: 'CF',
      folderName: '@CF',
      loadTarget: MOD_LOAD_TARGET.SERVER_ONLY,
      enabled: true,
      sizeBytes: 1024,
      remoteUpdatedAt: NOW,
      markAsInstalled: true,
    });
    expect(apiClient.mods.batchAdd).not.toHaveBeenCalled();
    expect(showToast.success).toHaveBeenCalled();
  });

  it('adds several selected items with batchAdd, toasts and closes', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
      added: [{}, {}] as ServerModDto[],
      mods: [],
      skippedCount: 0,
    } as never);
    const { result } = setup();
    await lookup(result, [cf, cot]);

    act(() => result.current.handleAddSelected());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.batchAdd).toHaveBeenCalledTimes(1);
    const [serverId, dto] = vi.mocked(apiClient.mods.batchAdd).mock.calls[0];
    expect(serverId).toBe(SERVER_ID);
    expect(dto.mods.map(m => m.workshopId)).toEqual([cf.workshopId, cot.workshopId]);
    expect(apiClient.mods.add).not.toHaveBeenCalled();
    expect(showToast.success).toHaveBeenCalled();
  });

  it('does nothing when no item is selected', async () => {
    const { result } = setup(new Set([cf.workshopId]));
    await lookup(result, [cf]);

    act(() => result.current.handleAddSelected());

    expect(apiClient.mods.add).not.toHaveBeenCalled();
    expect(apiClient.mods.batchAdd).not.toHaveBeenCalled();
  });

  it('ignores a second add while the first is in flight', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValue({ name: 'CF' } as ServerModDto);
    const { result } = setup();
    await lookup(result, [cf]);

    act(() => {
      result.current.handleAddSelected();
      result.current.handleAddSelected();
    });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(apiClient.mods.add).toHaveBeenCalledTimes(1);
  });

  it('ignores a second lookup while the first is in flight', async () => {
    vi.mocked(apiClient.mods.lookupWorkshop).mockResolvedValue(lookupOf([cf]));
    const { result } = setup();

    act(() => result.current.setInput('1559212036'));
    act(() => {
      result.current.handleLookup(submit);
      result.current.handleLookup(submit);
    });

    await waitFor(() => expect(result.current.lookupResult).not.toBeNull());
    expect(apiClient.mods.lookupWorkshop).toHaveBeenCalledTimes(1);
  });

  it('toasts and stays open when the add fails', async () => {
    vi.mocked(apiClient.mods.add).mockRejectedValueOnce(new Error('boom'));
    const { result } = setup();
    await lookup(result, [cf]);

    act(() => result.current.handleAddSelected());

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.isSubmitting).toBe(false));
  });

  it('toasts and stays open when the batch add fails', async () => {
    vi.mocked(apiClient.mods.batchAdd).mockRejectedValueOnce(new Error('boom'));
    const { result } = setup();
    await lookup(result, [cf, cot]);

    act(() => result.current.handleAddSelected());

    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        'Failed to Import Collection',
        'boom',
        undefined,
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
