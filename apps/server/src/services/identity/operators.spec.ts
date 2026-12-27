import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  initDatabase,
  sessions,
  users,
  verifyPassword,
} from '@aegis/database';

import { insertUser } from '../../__fixtures__/users';

import { LoginAttemptGuard } from './attempt-guard';
import {
  createOperator,
  deleteOperator,
  listOperators,
  listOperatorSessions,
  resetOperatorPassword,
  revokeOperatorSession,
  revokeOperatorSessions,
  setOperatorDisabled,
} from './operators';

describe('operators service', () => {
  let dbi: DatabaseInstance;
  const hub = { closeSession: vi.fn() };
  const guard = new LoginAttemptGuard();
  const deps = () => ({ db: dbi.db, sqlite: dbi.sqlite, hub, guard });

  beforeEach(() => {
    dbi = initDatabase({ dbPath: ':memory:' });
    hub.closeSession.mockClear();
  });

  afterEach(() => {
    dbi.close();
  });

  const addSession = (id: string, userId: string) =>
    dbi.db
      .insert(sessions)
      .values({
        id,
        userId,
        lastActiveAt: new Date(),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      })
      .run();
  const row = (id: string) => dbi.db.select().from(users).where(eq(users.id, id)).get();
  const sessionIds = () => dbi.db.select({ id: sessions.id }).from(sessions).all();

  it('stores only a hash of the temporary password of a new admin', () => {
    const result = createOperator(deps(), 'helper');

    if (result.kind !== 'ok') throw new Error(result.kind);
    const stored = row(result.operator.id);
    expect(stored).toMatchObject({ role: 'admin', mustChangePassword: true, disabled: false });
    expect(verifyPassword(result.temporaryPassword, stored?.passwordHash ?? '')).toBe(true);
    expect(stored?.passwordHash).not.toContain(result.temporaryPassword);
  });

  it('refuses a username that differs only in case', () => {
    insertUser(dbi, { username: 'Alex' });

    expect(createOperator(deps(), 'alex')).toEqual({ kind: 'username-taken' });
    expect(listOperators(dbi.db)).toHaveLength(1);
  });

  it.each([
    ['disable', (id: string) => setOperatorDisabled(deps(), id, true)],
    ['reset', (id: string) => resetOperatorPassword(deps(), id)],
    ['list sessions', (id: string) => listOperatorSessions(dbi.db, id)],
    ['end a session', (id: string) => revokeOperatorSession(deps(), id, 's1')],
    ['revoke all', (id: string) => revokeOperatorSessions(deps(), id)],
    ['delete', (id: string) => deleteOperator(deps(), id)],
  ])('refuses to %s for root, a setup account and an unknown id', (_name, act) => {
    const root = insertUser(dbi, { role: 'root' }).id;
    const setup = insertUser(dbi, { role: 'setup' }).id;
    addSession('s1', root);
    const before = row(root);

    expect(act(root)).toEqual({ kind: 'root' });
    expect(act(setup)).toEqual({ kind: 'not-found' });
    expect(act('nobody')).toEqual({ kind: 'not-found' });
    expect(row(root)).toEqual(before);
    expect(sessionIds()).toEqual([{ id: 's1' }]);
    expect(hub.closeSession).not.toHaveBeenCalled();
  });

  it.each([
    ['disabling', (id: string) => setOperatorDisabled(deps(), id, true)],
    ['resetting', (id: string) => resetOperatorPassword(deps(), id)],
    ['revoking all', (id: string) => revokeOperatorSessions(deps(), id)],
    ['deleting', (id: string) => deleteOperator(deps(), id)],
  ])('closes the streams of the admin when %s', (_name, act) => {
    const { id } = insertUser(dbi);
    addSession('s1', id);

    expect(act(id).kind).toBe('ok');

    expect(hub.closeSession).toHaveBeenCalledWith('s1');
    expect(sessionIds()).toEqual([]);
  });

  it('keeps the sessions when an account is enabled', () => {
    const { id } = insertUser(dbi, { disabled: true });
    addSession('s1', id);

    setOperatorDisabled(deps(), id, false);

    expect(row(id)?.disabled).toBe(false);
    expect(sessionIds()).toEqual([{ id: 's1' }]);
  });

  it('says so when the session is not the admin’s', () => {
    const { id } = insertUser(dbi);

    expect(revokeOperatorSession(deps(), id, 'nope')).toEqual({ kind: 'session-not-found' });
  });
});
