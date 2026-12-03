import { z } from 'zod';

import type { NotificationItem } from '@aegis/ui';

import { localStorageDriver } from '../storage';

import { USER_GREETING_ID_PREFIX } from './greeting.storage';

const STORAGE_KEY_PREFIX = 'dsm-notifications:';
const MAX_STORED = 50;

const storedItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  severity: z.enum(['info', 'success', 'warning', 'danger']),
  read: z.boolean(),
  timestamp: z.string().refine(value => !Number.isNaN(new Date(value).getTime())),
  actionLabel: z.string().optional(),
});
const storedListSchema = z.array(storedItemSchema);

const keyOf = (userId: string) => `${STORAGE_KEY_PREFIX}${userId}`;

export function loadNotifications(userId: string): NotificationItem[] {
  const stored = localStorageDriver.get(keyOf(userId), [], storedListSchema);
  return stored
    .filter(item => !item.id.startsWith(USER_GREETING_ID_PREFIX))
    .map(item => ({ ...item, timestamp: new Date(item.timestamp) }));
}

/** Keeps the first 50 items; greetings and action handlers are not persisted. */
export function saveNotifications(userId: string, items: readonly NotificationItem[]): void {
  const serialisable = items
    .filter(item => !item.id.startsWith(USER_GREETING_ID_PREFIX))
    .slice(0, MAX_STORED)
    .map(({ onAction: _onAction, timestamp, ...rest }) => ({
      ...rest,
      timestamp: new Date(timestamp).toISOString(),
    }));
  localStorageDriver.set(keyOf(userId), serialisable);
}

/** Removes every user's saved history; used at startup when nobody is signed in. */
export function clearAllNotificationHistories(): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(STORAGE_KEY_PREFIX)) keys.push(key);
    }
    keys.forEach(key => localStorageDriver.remove(key));
  } catch {
    // Storage is unavailable; there is nothing to sweep.
  }
}

export function clearNotifications(userId: string): void {
  localStorageDriver.remove(keyOf(userId));
}
