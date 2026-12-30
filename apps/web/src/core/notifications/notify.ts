import { isConnectionProblem } from '@aegis/api-client';
import type { ApiErrorParams } from '@aegis/api-contracts';
import type { ModuleNotificationCode } from '@aegis/module-api';
import { showToast } from '@aegis/ui';

import {
  i18n,
  type NotificationCode,
  resolveApiErrorMessage,
  resolveNotificationMessage,
} from '../i18n';

import { markConnectionToastShown } from './connection-outage';
import { type AddNotificationInput, useNotificationStore } from './notification.store';

let openServerSettings: (() => void) | undefined;

/** The app registers the navigation, because the router imports the features that import this file. */
export function registerServerSettingsNavigation(open: () => void): void {
  openServerSettings = open;
}

export function notifySuccess(
  code: NotificationCode | ModuleNotificationCode,
  params?: ApiErrorParams,
  duration?: number,
): string {
  const { title, description } = resolveNotificationMessage(code, params);
  return showToast.success(title, description, duration);
}

export function notifyWarning(
  code: NotificationCode | ModuleNotificationCode,
  params?: ApiErrorParams,
  duration?: number,
): string {
  const { title, description } = resolveNotificationMessage(code, params);
  return showToast.warning(title, description, duration);
}

export function notifyInfo(title: string, description?: string, duration?: number): string {
  return showToast.info(title, description, duration);
}

export function notifyError(title: string, description?: string, duration?: number): string {
  return showToast.error(title, description, duration);
}

export function notifyApiError(
  error: unknown,
  fallbackTitle = i18n.t('shell.errors.operationFailed'),
  fallbackDescription = i18n.t('shell.errors.unexpected'),
  duration?: number,
): string {
  if (isConnectionProblem(error)) markConnectionToastShown();
  const { title, description } = resolveApiErrorMessage(error, fallbackTitle, fallbackDescription);
  if ((error as { errorCode?: unknown } | null)?.errorCode !== 'CONFIG_PATH_INVALID') {
    return showToast.error(title, description, duration);
  }
  return showToast.error(title, description, duration, {
    label: i18n.t('shell.errors.openServerSettings'),
    onClick: () => openServerSettings?.(),
  });
}

/** A bell entry without a toast, for events that arrive while the operator is elsewhere. A repeat id replaces the entry. */
export function notifyBackground(input: AddNotificationInput): void {
  const { dismissNotification, addNotification } = useNotificationStore.getState();
  if (input.id !== undefined) dismissNotification(input.id.trim());
  addNotification({ ...input, read: false });
}
