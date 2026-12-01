import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import {
  isConnectionToastShown,
  markConnectionToastShown,
  resetConnectionOutage,
} from './connection-outage';
import { useNotificationStore } from './notification.store';
import { notifyApiError, notifyInfo, notifySuccess, notifyWarning } from './notify';

vi.mock('@aegis/ui', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/ui')>();
  return {
    ...actual,
    showToast: {
      ...actual.showToast,
      success: vi.fn(() => 'toast-success-id'),
      info: vi.fn(() => 'toast-info-id'),
      warning: vi.fn(() => 'toast-warning-id'),
      error: vi.fn(() => 'toast-error-id'),
    },
  };
});

describe('notify bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotificationStore.setState({ notifications: [] });
  });

  it('notifySuccess dispatches showToast.success and records unread success notification (REQ-03)', () => {
    const toastId = notifySuccess('SERVER_CREATED', { name: 'Chernarus 1PP' }, 5000);

    expect(toastId).toBe('toast-success-id');
    expect(showToast.success).toHaveBeenCalledWith(
      'Server Created',
      'Server "Chernarus 1PP" has been created successfully.',
      5000,
    );

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      title: 'Server Created',
      description: 'Server "Chernarus 1PP" has been created successfully.',
      severity: 'success',
      read: false,
    });
  });

  it('notifyWarning dispatches showToast.warning with the resolved copy and records an unread warning notification (AC-5)', () => {
    const toastId = notifyWarning('SERVER_INSTALL_PATH_MISSING', { path: '/srv/dayz' }, 7000);

    expect(toastId).toBe('toast-warning-id');
    expect(showToast.warning).toHaveBeenCalledWith(
      'Install folder not found',
      'The folder "/srv/dayz" does not exist yet. The server is saved; prepare it later.',
      7000,
    );
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
    expect(useNotificationStore.getState().notifications[0]).toMatchObject({
      title: 'Install folder not found',
      description:
        'The folder "/srv/dayz" does not exist yet. The server is saved; prepare it later.',
      severity: 'warning',
      read: false,
    });
  });

  it('notifyWarning resolves SERVER_EXECUTABLE_MISSING copy without a duration', () => {
    notifyWarning('SERVER_EXECUTABLE_MISSING', { path: '/srv/dayz' });

    expect(showToast.warning).toHaveBeenCalledWith(
      'Server files not found',
      '"/srv/dayz" has no DayZ server executable yet. The server is saved; install the server files later.',
      undefined,
    );
  });

  it('notifyInfo dispatches showToast.info and records unread info notification with or without description (REQ-03)', () => {
    const firstToastId = notifyInfo('Sync Started', 'Workshop mods are updating.', 3000);
    const secondToastId = notifyInfo('Maintenance Window');

    expect(firstToastId).toBe('toast-info-id');
    expect(secondToastId).toBe('toast-info-id');
    expect(showToast.info).toHaveBeenNthCalledWith(
      1,
      'Sync Started',
      'Workshop mods are updating.',
      3000,
    );
    expect(showToast.info).toHaveBeenNthCalledWith(2, 'Maintenance Window', undefined, undefined);

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(2);
    expect(stored[0]).toMatchObject({
      title: 'Maintenance Window',
      description: undefined,
      severity: 'info',
      read: false,
    });
    expect(stored[1]).toMatchObject({
      title: 'Sync Started',
      description: 'Workshop mods are updating.',
      severity: 'info',
      read: false,
    });
  });

  it('notifyApiError dispatches showToast.error and records unread danger notification for ApiError and fallback errors (REQ-03)', () => {
    const apiErr = new ApiError('Conflict', 409, {
      statusCode: 409,
      error: 'Conflict',
      errorCode: 'SERVER_NAME_CONFLICT',
      message: 'Exists',
      params: { name: 'Namalsk' },
    });

    const firstToastId = notifyApiError(apiErr, 'Create Failed', undefined, 6000);
    const secondToastId = notifyApiError(null);

    expect(firstToastId).toBe('toast-error-id');
    expect(secondToastId).toBe('toast-error-id');
    expect(showToast.error).toHaveBeenNthCalledWith(
      1,
      'Server Name Conflict',
      'A server named "Namalsk" already exists. Please choose a unique name.',
      6000,
    );
    expect(showToast.error).toHaveBeenNthCalledWith(
      2,
      'Operation Failed',
      'An unexpected error occurred. Please try again.',
      undefined,
    );

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(2);
    expect(stored[0]).toMatchObject({
      title: 'Operation Failed',
      description: 'An unexpected error occurred. Please try again.',
      severity: 'danger',
      read: false,
    });
    expect(stored[1]).toMatchObject({
      title: 'Server Name Conflict',
      description: 'A server named "Namalsk" already exists. Please choose a unique name.',
      severity: 'danger',
      read: false,
    });
  });
});

describe('notifyApiError and the connection outage gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotificationStore.setState({ notifications: [] });
    resetConnectionOutage();
  });

  it('marks the gate when the error is a connection problem and toasts it', () => {
    notifyApiError(new ApiError('x', 0, undefined, 'network'), 'Save Failed');

    expect(isConnectionToastShown()).toBe(true);
    expect(showToast.error).toHaveBeenCalledWith(
      'Connection problem',
      'Cannot reach the Aegis server. Check that it is running, then try again.',
      undefined,
    );
  });

  it('still toasts and records a connection problem when the gate is already set', () => {
    markConnectionToastShown();

    notifyApiError(new ApiError('x', 0, undefined, 'timeout'));

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(useNotificationStore.getState().notifications).toHaveLength(1);
    expect(isConnectionToastShown()).toBe(true);
  });

  it('does not mark the gate for other errors', () => {
    notifyApiError(new ApiError('x', 500, { message: 'Server broke' }));
    notifyApiError(new Error('plain'));

    expect(isConnectionToastShown()).toBe(false);
    expect(showToast.error).toHaveBeenCalledTimes(2);
  });
});
