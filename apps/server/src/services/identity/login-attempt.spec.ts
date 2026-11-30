import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  initDatabase,
  UNUSABLE_PASSWORD_HASH,
  users,
} from '@aegis/database';

import { dropEmailIndex, insertUser } from '../../__fixtures__/users';

import { LoginAttemptGuard } from './attempt-guard';
import { checkLogin } from './login-attempt';

const T0 = 1_700_000_000_000;
const RIGHT = 'right-password';

describe('checkLogin', () => {
  let dbi: DatabaseInstance;
  let clock: { now: number };
  let guard: LoginAttemptGuard;
  // Accepts RIGHT for any stored hash, never for a missing one (unknown login).
  let verify: ReturnType<typeof vi.fn<(password: string, hash: string | undefined) => boolean>>;

  beforeEach(() => {
    dbi = initDatabase({ dbPath: ':memory:' });
    clock = { now: T0 };
    guard = new LoginAttemptGuard({ now: () => clock.now });
    verify = vi.fn((password: string, hash: string | undefined) => {
      return hash !== undefined && hash !== UNUSABLE_PASSWORD_HASH && password === RIGHT;
    });
  });

  afterEach(() => {
    dbi.close();
  });

  const attempt = (usernameOrEmail: string, password = 'wrong') =>
    checkLogin({ db: dbi.db, guard, verify }, { usernameOrEmail, password });
  const failTimes = (usernameOrEmail: string, times: number) => {
    for (let i = 0; i < times; i++) attempt(usernameOrEmail);
  };

  describe('equal password work (AC-1)', () => {
    it('verifies once for an unknown login name', () => {
      attempt('ghost');

      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith('wrong', undefined);
    });

    it('verifies once for a known account with a wrong password', () => {
      insertUser(dbi, { username: 'admin' });

      attempt('admin');

      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith('wrong', expect.stringContaining(':'));
    });

    it('verifies once for a known account with the right password', () => {
      insertUser(dbi, { username: 'admin' });

      attempt('admin', RIGHT);

      expect(verify).toHaveBeenCalledTimes(1);
    });

    it('verifies once for an account with a locked password', () => {
      const locked = insertUser(dbi, { username: 'locked' });
      dbi.db
        .update(users)
        .set({ passwordHash: UNUSABLE_PASSWORD_HASH })
        .where(eq(users.id, locked.id))
        .run();

      const result = attempt('locked', RIGHT);

      expect(verify).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ kind: 'invalid' });
    });

    it('verifies once for an email held by two accounts', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      insertUser(dbi, { username: 'first', email: 'x@y.com' });
      insertUser(dbi, { username: 'second', email: 'x@y.com' });

      attempt('x@y.com', RIGHT);

      expect(verify).toHaveBeenCalledTimes(1);
    });

    it('verifies once when the login name is an email', () => {
      insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      attempt(' Admin@DSM.local ');

      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith('wrong', expect.stringContaining(':'));
    });
  });

  describe('results', () => {
    it('returns the user for the right password by username', () => {
      const admin = insertUser(dbi, { username: 'admin' });

      expect(attempt('admin', RIGHT)).toEqual({
        kind: 'ok',
        user: expect.objectContaining({ id: admin.id, username: 'admin' }),
      });
    });

    it('returns the user for the right password by email ignoring case and spaces', () => {
      const admin = insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      expect(attempt(' ADMIN@dsm.local ', RIGHT)).toEqual({
        kind: 'ok',
        user: expect.objectContaining({ id: admin.id }),
      });
    });

    it.each(['ghost', 'Admin', 'admin@other.local'])(
      'returns invalid for the unknown login name %j',
      name => {
        insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

        expect(attempt(name, RIGHT)).toEqual({ kind: 'invalid' });
      },
    );

    it('returns invalid for a wrong password', () => {
      insertUser(dbi, { username: 'admin' });

      expect(attempt('admin')).toEqual({ kind: 'invalid' });
    });

    it('refuses an email held by two accounts even with the right password (AC-3)', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      insertUser(dbi, { username: 'first', email: 'x@y.com' });
      insertUser(dbi, { username: 'second', email: 'x@y.com' });

      expect(attempt('x@y.com', RIGHT)).toEqual({ kind: 'invalid' });
    });

    it('still signs in each account of a shared email by its username (AC-3)', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      const first = insertUser(dbi, { username: 'first', email: 'x@y.com' });
      const second = insertUser(dbi, { username: 'second', email: 'x@y.com' });

      expect(attempt('first', RIGHT)).toMatchObject({ kind: 'ok', user: { id: first.id } });
      expect(attempt('second', RIGHT)).toMatchObject({ kind: 'ok', user: { id: second.id } });
    });
  });

  describe('delay after repeated failures (AC-7, AC-8)', () => {
    it('answers the first five failures as invalid', () => {
      insertUser(dbi, { username: 'admin' });

      for (let i = 0; i < 5; i++) expect(attempt('admin')).toEqual({ kind: 'invalid' });
    });

    it('delays the sixth attempt without any password work', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 5);
      verify.mockClear();

      expect(attempt('admin')).toEqual({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(verify).not.toHaveBeenCalled();
    });

    it('refuses the right password during the delay', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 5);
      verify.mockClear();

      expect(attempt('admin', RIGHT)).toEqual({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(verify).not.toHaveBeenCalled();
    });

    it('shares one counter between the username and the email of an account', () => {
      insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });
      failTimes('admin', 3);
      failTimes('Admin@dsm.local', 2);

      expect(attempt('admin@dsm.local')).toMatchObject({ kind: 'delayed' });
      expect(attempt('admin')).toMatchObject({ kind: 'delayed' });
    });

    it('does not delay other accounts', () => {
      insertUser(dbi, { username: 'admin' });
      const other = insertUser(dbi, { username: 'other' });
      failTimes('admin', 5);

      expect(attempt('other', RIGHT)).toMatchObject({ kind: 'ok', user: { id: other.id } });
    });

    it('does not count or extend with refused attempts', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 5);
      for (let i = 0; i < 10; i++) attempt('admin');

      clock.now = T0 + 1000;

      expect(attempt('admin')).toEqual({ kind: 'invalid' });
      expect(attempt('admin')).toEqual({ kind: 'delayed', retryAfterSeconds: 2 });
    });

    it('accepts the right password once the delay has passed', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 5);

      clock.now = T0 + 1000;

      expect(attempt('admin', RIGHT)).toMatchObject({ kind: 'ok' });
    });
  });

  describe('reset (AC-9)', () => {
    it('clears the counter after a successful sign-in', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 4);

      attempt('admin', RIGHT);
      failTimes('admin', 4);

      expect(attempt('admin')).toEqual({ kind: 'invalid' });
    });

    it('starts counting again after 15 minutes without a failure', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 4);

      clock.now = T0 + 15 * 60_000;
      failTimes('admin', 4);

      expect(attempt('admin')).toEqual({ kind: 'invalid' });
    });
  });

  describe('unknown login names (AC-10)', () => {
    it('delays an unknown name like a known one', () => {
      failTimes('ghost', 5);
      verify.mockClear();

      expect(attempt('ghost')).toEqual({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(verify).not.toHaveBeenCalled();
    });

    it.each(['admin', 'ghost'])('gives %j the delay of 1 then 2 seconds', name => {
      insertUser(dbi, { username: 'admin' });
      failTimes(name, 5);
      expect(attempt(name)).toEqual({ kind: 'delayed', retryAfterSeconds: 1 });

      clock.now = T0 + 1000;
      attempt(name);

      expect(attempt(name)).toEqual({ kind: 'delayed', retryAfterSeconds: 2 });
    });

    it('keeps a separate counter for each exact spelling of an unknown username', () => {
      failTimes('Ghost', 3);
      failTimes(' ghost ', 3);
      failTimes('GHOST', 3);

      expect(attempt('ghost')).toEqual({ kind: 'invalid' });
    });

    it('does not let failures of another spelling delay a real username', () => {
      insertUser(dbi, { username: 'alice' });
      failTimes('ALICE', 5);
      failTimes(' alice', 5);

      expect(attempt('alice', RIGHT)).toMatchObject({ kind: 'ok' });
    });

    it('delays an unknown username only for the exact spelling', () => {
      failTimes('Ghost', 5);

      expect(attempt('Ghost')).toMatchObject({ kind: 'delayed' });
      expect(attempt('ghost')).toEqual({ kind: 'invalid' });
    });

    it('folds case and surrounding spaces of an unknown email into one counter', () => {
      failTimes(' ALICE@X.COM ', 3);
      failTimes('alice@x.com', 2);

      expect(attempt('Alice@x.com')).toMatchObject({ kind: 'delayed' });
    });

    it('keeps separate counters for different unknown names', () => {
      failTimes('ghost', 5);

      expect(attempt('phantom')).toEqual({ kind: 'invalid' });
    });

    it('keeps the counter of a known account apart from a different-case unknown name', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('Admin', 5);

      expect(attempt('admin', RIGHT)).toMatchObject({ kind: 'ok' });
    });

    it('keeps one table entry for repeated failures of one unknown name', () => {
      failTimes('ghost', 3);
      failTimes('ghost', 3);

      expect(guard.size).toBe(1);
    });

    it('delays an email held by two accounts like an unknown name', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      insertUser(dbi, { username: 'first', email: 'x@y.com' });
      insertUser(dbi, { username: 'second', email: 'x@y.com' });
      failTimes('x@y.com', 5);

      expect(attempt('x@y.com')).toEqual({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(attempt('first', RIGHT)).toMatchObject({ kind: 'ok' });
    });
  });
});
