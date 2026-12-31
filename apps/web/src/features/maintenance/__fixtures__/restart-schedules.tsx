import { screen, within } from '@testing-library/react';
import { vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { RestartScheduleDto, RestartScheduleListResponseDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { AT, SERVER_ID } from './servers';

export const DEFAULT_TIMES = ['00:00', '06:00', '12:00', '18:00'];

export const slot = (timeOfDay: string, enabled = false): RestartScheduleDto => ({
  id: `44444444-4444-4444-8444-44444444${timeOfDay.replace(':', '')}`,
  serverId: SERVER_ID,
  timeOfDay,
  enabled,
  backup: false,
  createdAt: AT,
  updatedAt: AT,
});

export const listResponse = (
  overrides: Partial<RestartScheduleListResponseDto> = {},
): RestartScheduleListResponseDto => ({
  schedules: DEFAULT_TIMES.map(time => slot(time)),
  hostTimeZone: 'UTC',
  nextRunAt: null,
  ...overrides,
});

/** Stands in for the API: what a mutation stores is what the next list request returns. */
export function fakeRestartApi(initial = listResponse()) {
  let stored = initial.schedules;
  const api = apiClient.restartSchedules;
  return {
    list: vi.spyOn(api, 'list').mockImplementation(async () => ({ ...initial, schedules: stored })),
    create: vi.spyOn(api, 'create').mockImplementation(async (_serverId, dto) => {
      const created = slot(dto.timeOfDay, true);
      stored = [...stored, created].sort((a, b) => a.timeOfDay.localeCompare(b.timeOfDay));
      return created;
    }),
    update: vi.spyOn(api, 'update').mockImplementation(async (_serverId, id, dto) => {
      stored = stored.map(s => (s.id === id ? { ...s, ...dto } : s));
      return stored.find(s => s.id === id) as RestartScheduleDto;
    }),
    delete: vi.spyOn(api, 'delete').mockImplementation(async (_serverId, id) => {
      stored = stored.filter(s => s.id !== id);
      return { success: true };
    }),
  };
}

export const spyOnToasts = () => ({
  success: vi.spyOn(showToast, 'success').mockReturnValue('ok'),
  error: vi.spyOn(showToast, 'error').mockReturnValue('err'),
});

export const apiError = (status: number, errorCode: string) =>
  new ApiError('Request failed', status, {
    statusCode: status,
    error: 'Error',
    errorCode: errorCode as 'RESTART_SCHEDULE_NOT_FOUND',
    message: 'Request failed',
  });

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const addButton = () => screen.getByRole('button', { name: 'Add time' });
export const toggle = (time: string) =>
  screen.getByRole('switch', { name: `Toggle scheduled restart at ${time}` });
export const removeButton = (time: string) =>
  screen.getByRole('button', { name: `Remove scheduled restart at ${time}` });
export const dialogButton = (name: string) =>
  within(screen.getByRole('alertdialog')).getByRole('button', { name });
export const row = (time: string) =>
  screen.getByText(time, { selector: 'li span' }).closest('li') as HTMLElement;
export const nextRow = () =>
  screen.queryByText('Next', { selector: 'li *' })?.closest('li') ?? null;
export const times = () =>
  screen.queryAllByRole('listitem').map(item => item.textContent?.match(/\d\d:\d\d/)?.[0]);
