import type { ReactNode, SubmitEvent } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import { MOD_LOAD_TARGET, type ServerModDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { type DiscardGuard, UnsavedChangesScope } from '@aegis/web/core';

import { useLocalModForm } from './useLocalModForm';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: { ...actual.apiClient, mods: { ...actual.apiClient.mods, add: vi.fn() } },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const submit = { preventDefault: vi.fn() } as unknown as SubmitEvent;

describe('useLocalModForm', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
  });

  const setup = () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const slot: { current: DiscardGuard | null } = { current: null };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <UnsavedChangesScope>{children}</UnsavedChangesScope>
      </QueryClientProvider>
    );
    const hook = renderHook(
      () =>
        useLocalModForm({
          serverId: SERVER_ID,
          loadTarget: MOD_LOAD_TARGET.SERVER_ONLY,
          onClose,
          discardGuardSlot: slot,
        }),
      { wrapper },
    );
    return { ...hook, slot };
  };

  const fill = (result: ReturnType<typeof setup>['result'], name: string, folder: string) => {
    act(() => result.current.setName(name));
    act(() => result.current.setFolderName(folder));
  };

  it('starts with empty fields and no errors', () => {
    const { result } = setup();

    expect(result.current.name).toBe('');
    expect(result.current.folderName).toBe('');
    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.isPending).toBe(false);
  });

  it('publishes its discard guard into the slot', async () => {
    const { slot } = setup();

    await waitFor(() => expect(slot.current).not.toBeNull());
  });

  it('shows validation errors and does not call the API on an invalid submit', () => {
    const { result } = setup();
    fill(result, '', 'nope');

    act(() => result.current.handleSubmit(submit));

    expect(result.current.fieldErrors.name).toBe('Mod name is required.');
    expect(result.current.fieldErrors.folderName).toBe(
      'Mod folder name must start with @ and include at least one character.',
    );
    expect(apiClient.mods.add).not.toHaveBeenCalled();
  });

  it('adds a trimmed local mod, toasts and closes', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValueOnce({ name: 'Scripts' } as ServerModDto);
    const { result } = setup();
    fill(result, '  Scripts  ', '  @Scripts  ');

    act(() => result.current.handleSubmit(submit));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(apiClient.mods.add).toHaveBeenCalledWith(SERVER_ID, {
      sourceType: 'local',
      name: 'Scripts',
      folderName: '@Scripts',
      loadTarget: MOD_LOAD_TARGET.SERVER_ONLY,
      enabled: true,
    });
    expect(showToast.success).toHaveBeenCalled();
  });

  it('shows a 400 field error inline and raises no error toast', async () => {
    vi.mocked(apiClient.mods.add).mockRejectedValueOnce(
      new ApiError('Conflict', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'MOD_ALREADY_INSTALLED',
        message: 'Folder exists',
        fieldErrors: {
          folderName: { code: 'INVALID_VALUE', message: 'Folder "@Scripts" is in use.' },
        },
      }),
    );
    const { result } = setup();
    fill(result, 'Scripts', '@Scripts');

    act(() => result.current.handleSubmit(submit));

    await waitFor(() => expect(result.current.fieldErrors.folderName).toBeTruthy());
    expect(showToast.error).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('raises an error toast for a failure without field errors', async () => {
    vi.mocked(apiClient.mods.add).mockRejectedValueOnce(new Error('boom'));
    const { result } = setup();
    fill(result, 'Scripts', '@Scripts');

    act(() => result.current.handleSubmit(submit));

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.fieldErrors).toEqual({});
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores a second submit while the first is in flight', async () => {
    vi.mocked(apiClient.mods.add).mockResolvedValue({ name: 'Scripts' } as ServerModDto);
    const { result } = setup();
    fill(result, 'Scripts', '@Scripts');

    act(() => {
      result.current.handleSubmit(submit);
      result.current.handleSubmit(submit);
    });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(apiClient.mods.add).toHaveBeenCalledTimes(1);
  });

  it('confirmDiscard runs the action at once while the form is untouched', () => {
    const { result } = setup();
    const action = vi.fn();

    act(() => result.current.confirmDiscard(action));

    expect(action).toHaveBeenCalledTimes(1);
  });
});
