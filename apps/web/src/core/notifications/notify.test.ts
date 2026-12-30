import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import {
  isConnectionToastShown,
  markConnectionToastShown,
  resetConnectionOutage,
} from './connection-outage';
import { useNotificationStore } from './notification.store';
import {
  notifyApiError,
  notifyBackground,
  notifyInfo,
  notifySuccess,
  notifyWarning,
  registerServerSettingsNavigation,
} from './notify';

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

  it('notifySuccess raises a success toast and writes nothing to the bell (R-NTF-1)', () => {
    const toastId = notifySuccess('SERVER_CREATED', { name: 'Chernarus 1PP' }, 5000);

    expect(toastId).toBe('toast-success-id');
    expect(showToast.success).toHaveBeenCalledWith(
      'Server Created',
      'Server "Chernarus 1PP" has been created successfully.',
      5000,
    );

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('notifyWarning raises a warning toast with the resolved copy and writes nothing to the bell (R-NTF-1)', () => {
    const toastId = notifyWarning('SERVER_INSTALL_PATH_MISSING', { path: '/srv/dayz' }, 7000);

    expect(toastId).toBe('toast-warning-id');
    expect(showToast.warning).toHaveBeenCalledWith(
      'Install folder not found',
      'The folder "/srv/dayz" does not exist yet. The server is saved; prepare it later.',
      7000,
    );
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('notifyWarning resolves SERVER_EXECUTABLE_MISSING copy without a duration', () => {
    notifyWarning('SERVER_EXECUTABLE_MISSING', { path: '/srv/dayz' });

    expect(showToast.warning).toHaveBeenCalledWith(
      'Server files not found',
      '"/srv/dayz" has no DayZ server executable yet. The server is saved; install the server files later.',
      undefined,
    );
  });

  it('notifyInfo raises an info toast with or without description and writes nothing to the bell (R-NTF-1)', () => {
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

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('notifyApiError raises an error toast for ApiError and fallback errors and writes nothing to the bell (R-NTF-1)', () => {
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

    expect(useNotificationStore.getState().notifications).toEqual([]);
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

  it('still toasts a connection problem, without a bell entry, when the gate is already set', () => {
    markConnectionToastShown();

    notifyApiError(new ApiError('x', 0, undefined, 'timeout'));

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(useNotificationStore.getState().notifications).toEqual([]);
    expect(isConnectionToastShown()).toBe(true);
  });

  it('does not mark the gate for other errors', () => {
    notifyApiError(new ApiError('x', 500, { message: 'Server broke' }));
    notifyApiError(new Error('plain'));

    expect(isConnectionToastShown()).toBe(false);
    expect(showToast.error).toHaveBeenCalledTimes(2);
  });
});

describe('notifyBackground (R-NTF-2, R-NTF-6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotificationStore.setState({ notifications: [] });
  });

  it('adds an unread bell entry with severity, title, description and a time, and raises no toast', () => {
    notifyBackground({
      title: 'Scheduled stop failed',
      description: 'No RCON login response.',
      severity: 'danger',
    });

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      title: 'Scheduled stop failed',
      description: 'No RCON login response.',
      severity: 'danger',
      read: false,
    });
    expect(stored[0].timestamp).toBeInstanceOf(Date);
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.info).not.toHaveBeenCalled();
    expect(showToast.warning).not.toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('keeps the action label and handler so an entry can link to where the operator acts', () => {
    const onAction = vi.fn();
    notifyBackground({ title: 'Stop failed', actionLabel: 'Open Stop tile', onAction });

    const [entry] = useNotificationStore.getState().notifications;
    expect(entry.actionLabel).toBe('Open Stop tile');
    entry.onAction?.(entry);
    expect(onAction).toHaveBeenCalledWith(entry);
  });

  it('replaces an entry that has the same id instead of adding a second one', () => {
    notifyBackground({ id: 'server.stop.failed:s1', title: 'First', severity: 'danger' });
    useNotificationStore.getState().markAsRead('server.stop.failed:s1');
    notifyBackground({ id: 'server.stop.failed:s1', title: 'Second', severity: 'danger' });

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: 'server.stop.failed:s1', title: 'Second', read: false });
  });
});

describe('notifyApiError for CONFIG_PATH_INVALID', () => {
  const pathError = new ApiError('bad path', 400, {
    statusCode: 400,
    error: 'Bad Request',
    errorCode: 'CONFIG_PATH_INVALID',
    message: 'bad path',
    params: { reason: 'installDirMissing' },
  });
  const lastAction = () => vi.mocked(showToast.error).mock.calls.at(-1)?.[3];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers the Server settings action, which does nothing before the app registers it', () => {
    notifyApiError(pathError);

    expect(lastAction()?.label).toBe('Open Server settings');
    expect(() => lastAction()?.onClick()).not.toThrow();
  });

  it('runs the registered navigation when the action is chosen', () => {
    const open = vi.fn();
    registerServerSettingsNavigation(open);

    notifyApiError(pathError);
    expect(open).not.toHaveBeenCalled();
    lastAction()?.onClick();

    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another code', new ApiError('x', 500)],
    ['no error object', null],
  ])('offers no action for %s', (_name, error) => {
    notifyApiError(error);

    expect(lastAction()).toBeUndefined();
  });
});
