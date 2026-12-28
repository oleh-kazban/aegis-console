import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  initDatabase,
  sessions,
  UNUSABLE_PASSWORD_HASH,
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
  resetPasswordFromHost,
  revokeOperatorSession,
  revokeOperatorSessions,
  setOperatorDisabled,
} from './operators';

function insertSession({ db }: DatabaseInstance, id: string, userId: string) {
  db.insert(sessions)
    .values({
      id,
      userId,
      lastActiveAt: new Date(),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    })
    .run();
}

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
    insertSession(dbi, 's1', root);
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
    insertSession(dbi, 's1', id);

    expect(act(id).kind).toBe('ok');

    expect(hub.closeSession).toHaveBeenCalledWith('s1');
    expect(sessionIds()).toEqual([]);
  });

  it('keeps the sessions when an account is enabled', () => {
    const { id } = insertUser(dbi, { disabled: true });
    insertSession(dbi, 's1', id);

    setOperatorDisabled(deps(), id, false);

    expect(row(id)?.disabled).toBe(false);
    expect(sessionIds()).toEqual([{ id: 's1' }]);
  });

  it('says so when the session is not the admin’s', () => {
    const { id } = insertUser(dbi);

    expect(revokeOperatorSession(deps(), id, 'nope')).toEqual({ kind: 'session-not-found' });
  });
});

describe('password reset from the host', () => {
  let dbi: DatabaseInstance;

  beforeEach(() => {
    dbi = initDatabase({ dbPath: ':memory:' });
  });

  afterEach(() => {
    dbi.close();
  });

  const reset = (username: string) => resetPasswordFromHost(dbi, username);
  const stored = () => dbi.db.select().from(users).orderBy(users.id).all();
  const row = (id: string) => dbi.db.select().from(users).where(eq(users.id, id)).get();
  const sessionIds = () =>
    dbi.db
      .select({ id: sessions.id })
      .from(sessions)
      .all()
      .map(s => s.id);

  it.each(['root', 'admin'] as const)(
    'gives a %s account a temporary password that must be changed and ends only its sessions',
    role => {
      const target = insertUser(dbi, { role, username: 'target' });
      const other = insertUser(dbi, { username: 'other' });
      insertSession(dbi, 't1', target.id);
      insertSession(dbi, 't2', target.id);
      insertSession(dbi, 'o1', other.id);
      const otherBefore = row(other.id);

      const result = reset('target');

      if (result.kind !== 'ok') throw new Error(result.kind);
      expect(result).toMatchObject({ username: 'target', disabled: false });
      expect(result.temporaryPassword).toHaveLength(16);
      const after = row(target.id);
      expect(after).toMatchObject({ role, mustChangePassword: true });
      expect(verifyPassword(result.temporaryPassword, after?.passwordHash ?? '')).toBe(true);
      expect(verifyPassword(target.password, after?.passwordHash ?? '')).toBe(false);
      expect(sessionIds()).toEqual(['o1']);
      expect(row(other.id)).toEqual(otherBefore);
    },
  );

  it('generates another password on every reset', () => {
    insertUser(dbi, { username: 'target' });

    const [first, second] = [reset('target'), reset('target')];

    if (first.kind !== 'ok' || second.kind !== 'ok') throw new Error('refused');
    expect(second.temporaryPassword).not.toBe(first.temporaryPassword);
  });

  it('resets a disabled account and leaves it disabled', () => {
    const { id } = insertUser(dbi, { username: 'gone', disabled: true });
    insertSession(dbi, 's1', id);
    const before = row(id);

    expect(reset('gone')).toMatchObject({ kind: 'ok', disabled: true });
    expect(row(id)?.disabled).toBe(true);
    expect(row(id)?.passwordHash).not.toBe(before?.passwordHash);
    expect(sessionIds()).toEqual([]);
  });

  it('matches the only account in another letter case and reports the stored name', () => {
    insertUser(dbi, { username: 'Alex' });

    expect(reset('aLEX')).toMatchObject({ kind: 'ok', username: 'Alex' });
  });

  it('resets only the exact match of two accounts that differ in case', () => {
    const upper = insertUser(dbi, { username: 'Alex' }).id;
    const lower = insertUser(dbi, { username: 'alex' }).id;
    const before = row(upper);

    expect(reset('alex')).toMatchObject({ kind: 'ok', username: 'alex' });
    expect(row(upper)).toEqual(before);
    expect(row(lower)?.mustChangePassword).toBe(true);
    expect(reset('ALEX')).toEqual({ kind: 'not-found', setupPending: true });
  });

  it.each([
    ['an unknown name', 'nobody'],
    ['the email address of an account', 'boss@example.com'],
    ['the locked seeded admin', 'admin'],
    ['an empty name', ''],
    ['a name with surrounding spaces', ' boss '],
  ])('refuses %s and changes nothing', (_name, input) => {
    const root = insertUser(dbi, { role: 'root', username: 'boss', email: 'boss@example.com' });
    insertUser(dbi, { username: 'admin', passwordHash: UNUSABLE_PASSWORD_HASH });
    insertSession(dbi, 's1', root.id);
    const before = stored();

    expect(reset(input)).toEqual({ kind: 'not-found', setupPending: false });
    expect(stored()).toEqual(before);
    expect(sessionIds()).toEqual(['s1']);
  });

  it('refuses a setup account and points to setup even when a root exists', () => {
    insertUser(dbi, { role: 'root' });
    insertUser(dbi, { role: 'setup', username: 'starter' });
    const before = stored();

    expect(reset('starter')).toEqual({ kind: 'not-found', setupPending: true });
    expect(stored()).toEqual(before);
  });

  it('points to setup when there is no root yet', () => {
    expect(reset('nobody')).toEqual({ kind: 'not-found', setupPending: true });
  });

  it('still resets an admin when there is no root', () => {
    insertUser(dbi, { username: 'helper' });

    expect(reset('helper').kind).toBe('ok');
  });

  it('keeps the password when the sessions cannot be ended', () => {
    const { id } = insertUser(dbi, { username: 'target' });
    insertSession(dbi, 's1', id);
    dbi.sqlite.exec(
      "CREATE TRIGGER keep BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'no'); END",
    );
    const before = stored();

    expect(() => reset('target')).toThrow();
    expect(stored()).toEqual(before);
    expect(sessionIds()).toEqual(['s1']);
  });
});
