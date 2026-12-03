import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadNotifications } from './notification.storage';
import { MAX_NOTIFICATIONS, useNotificationStore } from './notification.store';

const initialNotificationsOnLoad = useNotificationStore.getState().notifications;

describe('useNotificationStore', () => {
  beforeEach(() => {
    useNotificationStore.setState({ notifications: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('initializes with an empty notifications array for production mock parity (REQ-06, GUARD-02)', () => {
    expect(initialNotificationsOnLoad).toEqual([]);
  });

  it('prepends newest notifications first with default severity, read=false, unique id, and timestamp (REQ-02)', () => {
    const { addNotification } = useNotificationStore.getState();

    const first = addNotification({ title: '  First alert  ', description: 'Details 1' });
    const second = addNotification({ title: 'Second alert', severity: 'warning' });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.id).toBeTruthy();
    expect(second!.id).toBeTruthy();
    expect(second!.id).not.toBe(first!.id);
    expect(first!.title).toBe('First alert');
    expect(first!.severity).toBe('info');
    expect(first!.read).toBe(false);
    expect(first!.timestamp).toBeInstanceOf(Date);
    expect(second!.severity).toBe('warning');

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(2);
    expect(stored[0].id).toBe(second!.id);
    expect(stored[1].id).toBe(first!.id);
  });

  it('generates fallback IDs when crypto.randomUUID is unavailable', () => {
    vi.stubGlobal('crypto', undefined);
    const { addNotification } = useNotificationStore.getState();

    const first = addNotification({ title: 'Fallback 1' });
    const second = addNotification({ title: 'Fallback 2' });

    expect(first?.id).toMatch(/^notif-\d+-1$/);
    expect(second?.id).toMatch(/^notif-\d+-2$/);
  });

  it('retains at most MAX_NOTIFICATIONS (50) newest items and preserves duplicate titles (REQ-02, Q3)', () => {
    expect(MAX_NOTIFICATIONS).toBe(50);
    const { addNotification } = useNotificationStore.getState();

    for (let i = 1; i <= 55; i += 1) {
      addNotification({ title: i <= 2 ? 'Duplicate Title' : `Alert ${i}` });
    }

    const stored = useNotificationStore.getState().notifications;
    expect(stored).toHaveLength(50);
    expect(stored[0].title).toBe('Alert 55');
    expect(stored[49].title).toBe('Alert 6');

    addNotification({ title: 'Duplicate Title' });
    addNotification({ title: 'Duplicate Title' });

    const afterDuplicates = useNotificationStore.getState().notifications;
    expect(afterDuplicates).toHaveLength(50);
    expect(afterDuplicates[0].title).toBe('Duplicate Title');
    expect(afterDuplicates[1].title).toBe('Duplicate Title');
    expect(afterDuplicates[0].id).not.toBe(afterDuplicates[1].id);
  });

  it('marks a single notification as read, marks all as read, dismisses, and clears all (REQ-02)', () => {
    const { addNotification, markAsRead, markAllAsRead, dismissNotification, clearAll } =
      useNotificationStore.getState();

    const oldest = addNotification({ title: 'Oldest' })!;
    const middle = addNotification({ title: 'Middle', read: true })!;
    const newest = addNotification({ title: 'Newest' })!;

    markAsRead(newest.id);
    let stored = useNotificationStore.getState().notifications;
    expect(stored.find(n => n.id === newest.id)?.read).toBe(true);
    expect(stored.find(n => n.id === oldest.id)?.read).toBe(false);

    markAllAsRead();
    stored = useNotificationStore.getState().notifications;
    expect(stored.every(n => n.read)).toBe(true);

    dismissNotification(middle.id);
    stored = useNotificationStore.getState().notifications;
    expect(stored.map(n => n.id)).toEqual([newest.id, oldest.id]);

    clearAll();
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('refuses blank titles, unknown IDs, already-read IDs, and empty no-ops without mutating state (GUARD-01)', () => {
    const { addNotification, markAsRead, markAllAsRead, dismissNotification, clearAll } =
      useNotificationStore.getState();

    // Empty store no-ops
    const emptyBefore = useNotificationStore.getState().notifications;
    markAllAsRead();
    expect(useNotificationStore.getState().notifications).toBe(emptyBefore);
    clearAll();
    expect(useNotificationStore.getState().notifications).toBe(emptyBefore);

    // Blank title refusal
    const rejected = addNotification({ title: '   \t\n  ' });
    expect(rejected).toBeNull();
    expect(useNotificationStore.getState().notifications).toBe(emptyBefore);

    // Seed one unread and one read item
    const unread = addNotification({ title: 'Unread item' })!;
    const readItem = addNotification({ title: 'Already read', read: true })!;
    const snapshot = useNotificationStore.getState().notifications;

    // Unknown ID & already-read ID refusals preserve exact array reference
    markAsRead('missing-id');
    expect(useNotificationStore.getState().notifications).toBe(snapshot);

    markAsRead(readItem.id);
    expect(useNotificationStore.getState().notifications).toBe(snapshot);

    dismissNotification('missing-id');
    expect(useNotificationStore.getState().notifications).toBe(snapshot);

    // Mark remaining unread item read, then markAllAsRead becomes a no-op
    markAsRead(unread.id);
    const allReadSnapshot = useNotificationStore.getState().notifications;
    markAllAsRead();
    expect(useNotificationStore.getState().notifications).toBe(allReadSnapshot);
  });

  it('deduplicates deterministic id additions, rejects blank explicit ids, and keeps appending when id is omitted (REQ-04, GUARD-01)', () => {
    const { addNotification } = useNotificationStore.getState();

    // Blank explicit id refused with zero mutation
    const emptyBefore = useNotificationStore.getState().notifications;
    expect(addNotification({ id: '   ', title: 'Valid title' })).toBeNull();
    expect(useNotificationStore.getState().notifications).toBe(emptyBefore);

    // First deterministic id inserts cleanly (trimmed)
    const first = addNotification({ id: '  user-greeting:u1  ', title: 'Welcome' });
    expect(first).not.toBeNull();
    expect(first!.id).toBe('user-greeting:u1');

    const snapshot = useNotificationStore.getState().notifications;
    expect(snapshot).toHaveLength(1);

    // Duplicate deterministic id returns null with zero mutation
    const duplicate = addNotification({ id: 'user-greeting:u1', title: 'Welcome again' });
    expect(duplicate).toBeNull();
    expect(useNotificationStore.getState().notifications).toBe(snapshot);

    // Omitting id continues appending without deduplication
    const unnamedA = addNotification({ title: 'Server notice' });
    const unnamedB = addNotification({ title: 'Server notice' });
    expect(unnamedA).not.toBeNull();
    expect(unnamedB).not.toBeNull();
    expect(unnamedA!.id).not.toBe(unnamedB!.id);
    expect(useNotificationStore.getState().notifications).toHaveLength(3);
  });
});

/**
 * R-NTF-3 contract assumed for the store (names are my pick; development may rename and tell me):
 *  - `hydrate(userId)` loads that user's saved entries into memory (replacing what is there)
 *    and makes `userId` the owner: every later add, read, dismiss and clear is saved under that user.
 *  - `reset()` empties memory and forgets the owner, so later changes are not saved anywhere.
 *    It does not delete the saved history; sign-out calls `clearNotifications(userId)` for that.
 */
describe('useNotificationStore persistence (R-NTF-3)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useNotificationStore.getState().reset();
  });

  it('starts empty when the user has no saved history', () => {
    useNotificationStore.getState().hydrate('user-1');

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('keeps entries across a reload: a new session hydrates what the last one added', () => {
    const store = useNotificationStore.getState();
    store.hydrate('user-1');
    store.addNotification({ id: 'a', title: 'Stop failed', severity: 'danger' });
    store.addNotification({ id: 'b', title: 'Sign-in failed', severity: 'danger' });

    // A page reload loses memory but not storage.
    useNotificationStore.setState({ notifications: [] });
    useNotificationStore.getState().hydrate('user-1');

    const restored = useNotificationStore.getState().notifications;
    expect(restored.map(entry => entry.id)).toEqual(['b', 'a']);
    expect(restored[0].timestamp).toBeInstanceOf(Date);
  });

  it('saves read, read-all, dismiss and clear changes', () => {
    const store = useNotificationStore.getState();
    store.hydrate('user-1');
    store.addNotification({ id: 'a', title: 'A' });
    store.addNotification({ id: 'b', title: 'B' });
    store.addNotification({ id: 'c', title: 'C' });

    store.markAsRead('a');
    expect(loadNotifications('user-1').find(entry => entry.id === 'a')?.read).toBe(true);

    store.markAllAsRead();
    expect(loadNotifications('user-1').every(entry => entry.read)).toBe(true);

    store.dismissNotification('b');
    expect(loadNotifications('user-1').map(entry => entry.id)).toEqual(['c', 'a']);

    store.clearAll();
    expect(loadNotifications('user-1')).toEqual([]);
  });

  it('keeps at most 50 saved entries', () => {
    const store = useNotificationStore.getState();
    store.hydrate('user-1');
    for (let index = 0; index < MAX_NOTIFICATIONS + 5; index += 1) {
      store.addNotification({ id: `n${index}`, title: `N${index}` });
    }

    expect(loadNotifications('user-1')).toHaveLength(MAX_NOTIFICATIONS);
  });

  it('does not show one user the history of another', () => {
    const store = useNotificationStore.getState();
    store.hydrate('user-1');
    store.addNotification({ id: 'mine', title: 'Mine' });

    useNotificationStore.getState().hydrate('user-2');

    expect(useNotificationStore.getState().notifications).toEqual([]);
    useNotificationStore.getState().addNotification({ id: 'theirs', title: 'Theirs' });
    expect(loadNotifications('user-1').map(entry => entry.id)).toEqual(['mine']);
    expect(loadNotifications('user-2').map(entry => entry.id)).toEqual(['theirs']);
  });

  it('survives corrupt saved data by starting empty', () => {
    const store = useNotificationStore.getState();
    store.hydrate('user-1');
    store.addNotification({ id: 'a', title: 'A' });
    const [key] = Object.keys(window.localStorage);
    window.localStorage.setItem(key, '{broken');

    useNotificationStore.getState().hydrate('user-1');

    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('reset empties memory and later changes are not saved', () => {
    const store = useNotificationStore.getState();
    store.hydrate('user-1');
    store.addNotification({ id: 'a', title: 'A' });

    useNotificationStore.getState().reset();
    expect(useNotificationStore.getState().notifications).toEqual([]);

    const keysBefore = Object.keys(window.localStorage);
    const valuesBefore = keysBefore.map(key => window.localStorage.getItem(key));
    useNotificationStore.getState().addNotification({ id: 'orphan', title: 'Orphan' });

    expect(Object.keys(window.localStorage)).toEqual(keysBefore);
    expect(keysBefore.map(key => window.localStorage.getItem(key))).toEqual(valuesBefore);
  });
});
