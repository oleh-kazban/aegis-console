import { isConnectionProblem } from '@aegis/api-client';
import type { ApiErrorParams } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { type NotificationCode, resolveApiErrorMessage, resolveNotificationMessage } from '../i18n';

import { markConnectionToastShown } from './connection-outage';
import { useNotificationStore } from './notification.store';

export function notifySuccess(
  code: NotificationCode,
  params?: ApiErrorParams,
  duration?: number,
): string {
  const { title, description } = resolveNotificationMessage(code, params);
  useNotificationStore.getState().addNotification({ title, description, severity: 'success' });
  return showToast.success(title, description, duration);
}

export function notifyWarning(
  code: NotificationCode,
  params?: ApiErrorParams,
  duration?: number,
): string {
  const { title, description } = resolveNotificationMessage(code, params);
  useNotificationStore.getState().addNotification({ title, description, severity: 'warning' });
  return showToast.warning(title, description, duration);
}

export function notifyInfo(title: string, description?: string, duration?: number): string {
  useNotificationStore.getState().addNotification({ title, description, severity: 'info' });
  return showToast.info(title, description, duration);
}

export function notifyApiError(
  error: unknown,
  fallbackTitle = 'Operation Failed',
  fallbackDescription = 'An unexpected error occurred. Please try again.',
  duration?: number,
): string {
  if (isConnectionProblem(error)) markConnectionToastShown();
  const { title, description } = resolveApiErrorMessage(error, fallbackTitle, fallbackDescription);
  useNotificationStore.getState().addNotification({ title, description, severity: 'danger' });
  return showToast.error(title, description, duration);
}
