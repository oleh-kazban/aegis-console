/**
 * Contract assumed for R-NTF-3 (module `notification.storage.ts`, not written yet):
 *  - `loadNotifications(userId): NotificationItem[]` never throws; returns [] for missing, corrupt or invalid data.
 *  - `saveNotifications(userId, items): void` never throws (quota or missing storage); keeps the first 50 items.
 *  - `clearNotifications(userId): void` removes that user's key only.
 *  - One localStorage key per user; the tests find it by diffing the keys, so its name is free.
 *  - `onAction` functions are not serialisable and are dropped; timestamps come back as `Date`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NotificationItem } from '@aegis/ui';

import {
  clearAllNotificationHistories,
  clearNotifications,
  loadNotifications,
  saveNotifications,
} from './notification.storage';
import { MAX_NOTIFICATIONS } from './notification.store';

function item(id: string, extra: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id,
    title: `Title ${id}`,
    description: `Description ${id}`,
    severity: 'danger',
    read: false,
    timestamp: new Date('2026-12-01T10:00:00.000Z'),
    ...extra,
  };
}

function storageKeys(): string[] {
  return Object.keys(window.localStorage);
}

function keyOf(userId: string): string {
  window.localStorage.clear();
  saveNotifications(userId, [item('probe')]);
  const [key] = storageKeys();
  window.localStorage.clear();
  return key;
}

describe('notification.storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('returns an empty list when nothing is stored', () => {
    expect(loadNotifications('user-1')).toEqual([]);
  });

  it('round-trips entries newest first and revives timestamps to Date', () => {
    saveNotifications('user-1', [item('b', { read: true }), item('a')]);

    const loaded = loadNotifications('user-1');
    expect(loaded.map(entry => entry.id)).toEqual(['b', 'a']);
    expect(loaded[0]).toMatchObject({
      title: 'Title b',
      description: 'Description b',
      severity: 'danger',
      read: true,
    });
    expect(loaded[0].timestamp).toBeInstanceOf(Date);
    expect((loaded[0].timestamp as Date).toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('keeps the action label and drops the action handler', () => {
    saveNotifications('user-1', [
      item('a', { actionLabel: 'Open FAQ', onAction: () => undefined }),
    ]);

    const [loaded] = loadNotifications('user-1');
    expect(loaded.actionLabel).toBe('Open FAQ');
    expect(loaded.onAction).toBeUndefined();
  });

  it('keeps entries of two users apart and uses a different key per user', () => {
    saveNotifications('user-1', [item('mine')]);
    saveNotifications('user-2', [item('theirs')]);

    expect(loadNotifications('user-1').map(entry => entry.id)).toEqual(['mine']);
    expect(loadNotifications('user-2').map(entry => entry.id)).toEqual(['theirs']);
    expect(storageKeys()).toHaveLength(2);
    expect(keyOf('user-1')).not.toBe(keyOf('user-2'));
  });

  it('stores at most 50 entries and keeps the newest', () => {
    const many = Array.from({ length: MAX_NOTIFICATIONS + 10 }, (_, index) => item(`n${index}`));

    saveNotifications('user-1', many);

    const loaded = loadNotifications('user-1');
    expect(loaded).toHaveLength(50);
    expect(loaded[0].id).toBe('n0');
    expect(loaded[49].id).toBe('n49');
  });

  it('clearNotifications removes only that user history', () => {
    saveNotifications('user-1', [item('mine')]);
    saveNotifications('user-2', [item('theirs')]);

    clearNotifications('user-1');

    expect(loadNotifications('user-1')).toEqual([]);
    expect(loadNotifications('user-2')).toHaveLength(1);
    expect(storageKeys()).toHaveLength(1);
  });

  it('clearAllNotificationHistories removes every notification key and nothing else', () => {
    saveNotifications('user-1', [item('a')]);
    saveNotifications('user-2', [item('b')]);
    window.localStorage.setItem('dsm-notifications:', '[]');
    window.localStorage.setItem('dsm_access_token', 'keep-token');
    window.localStorage.setItem('other', 'keep');
    window.localStorage.setItem('x-dsm-notifications:user-1', 'keep');

    clearAllNotificationHistories();

    expect(storageKeys().sort()).toEqual([
      'dsm_access_token',
      'other',
      'x-dsm-notifications:user-1',
    ]);
  });

  it('clearAllNotificationHistories does nothing on empty storage', () => {
    expect(() => clearAllNotificationHistories()).not.toThrow();
    expect(storageKeys()).toEqual([]);
  });

  it('clearAllNotificationHistories does not throw when the storage cannot be read', () => {
    saveNotifications('user-1', [item('a')]);
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('denied');
    });

    expect(() => clearAllNotificationHistories()).not.toThrow();
  });

  it('returns an empty list for corrupt JSON', () => {
    const key = keyOf('user-1');
    window.localStorage.setItem(key, '{not json');

    expect(loadNotifications('user-1')).toEqual([]);
  });

  it.each([
    ['an object', { wrong: 'shape' }],
    ['entries without a title', [{ id: 'a', severity: 'info', read: false, timestamp: 'x' }]],
    ['entries with an unknown severity', [{ ...item('a'), severity: 'loud' }]],
    ['entries with an unparsable timestamp', [{ ...item('a'), timestamp: 'not a date' }]],
  ])('returns an empty list for %s', (_label, payload) => {
    const key = keyOf('user-1');
    window.localStorage.setItem(key, JSON.stringify(payload));

    expect(loadNotifications('user-1')).toEqual([]);
  });

  it('does not throw when the storage quota is exceeded', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    expect(() => saveNotifications('user-1', [item('a')])).not.toThrow();
  });

  it('does not throw when the storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });

    expect(loadNotifications('user-1')).toEqual([]);
  });
});
