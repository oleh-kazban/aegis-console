import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  hashPassword,
  initDatabase,
  UNUSABLE_PASSWORD_HASH,
  users,
  verifyPassword,
  verifyPasswordEqualWork,
} from '@aegis/database';

import { dropEmailIndex, insertUser, legacyPasswordHash } from '../../__fixtures__/users';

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
      expect(verify).toHaveBeenCalledWith('wrong', expect.stringMatching(/^scrypt\$/));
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
      expect(result).toEqual({ kind: 'invalid', reason: 'wrong_password', account: 'locked' });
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
      expect(verify).toHaveBeenCalledWith('wrong', expect.stringMatching(/^scrypt\$/));
    });
  });

  describe('disabled account (AC-12, NFR-4)', () => {
    const insertDisabled = () => insertUser(dbi, { username: 'gone', disabled: true });

    it('refuses the right password and still verifies exactly once', () => {
      insertDisabled();

      expect(attempt('gone', RIGHT)).toEqual({
        kind: 'invalid',
        reason: 'disabled',
        account: 'gone',
      });
      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith(RIGHT, expect.stringMatching(/^scrypt\$/));
    });

    it('counts the attempt towards the sign-in delay', () => {
      insertDisabled();

      failTimes('gone', 5);

      expect(attempt('gone', RIGHT)).toMatchObject({ kind: 'delayed' });
    });
  });

  describe('matched account of a refused sign-in (audit AC-6, AC-7)', () => {
    it('is the stored username, not the typed email, for invalid and delayed results', () => {
      insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      expect(attempt(' ADMIN@dsm.local ')).toMatchObject({ kind: 'invalid', account: 'admin' });
      failTimes('admin', 4);

      expect(attempt('Admin@DSM.local')).toMatchObject({ kind: 'delayed', account: 'admin' });
    });

    it('is null, never the typed value, when nothing matches', () => {
      expect(attempt('typed-secret')).toMatchObject({ kind: 'invalid', account: null });
      failTimes('typed-secret', 4);

      expect(attempt('typed-secret')).toMatchObject({ kind: 'delayed', account: null });
    });
  });

  describe('results', () => {
    it('returns the user for the right password by username', () => {
      const admin = insertUser(dbi, { username: 'admin' });

      expect(attempt('admin', RIGHT)).toEqual({
        kind: 'ok',
        user: expect.objectContaining({ id: admin.id, username: 'admin' }),
        rehash: 'none',
      });
    });

    it('returns the user for the right password by email ignoring case and spaces', () => {
      const admin = insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      expect(attempt(' ADMIN@dsm.local ', RIGHT)).toEqual({
        kind: 'ok',
        user: expect.objectContaining({ id: admin.id }),
        rehash: 'none',
      });
    });

    it.each(['ghost', 'admins', 'admin@other.local'])(
      'returns invalid for the unknown login name %j',
      name => {
        insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

        expect(attempt(name, RIGHT)).toEqual({
          kind: 'invalid',
          reason: 'unknown_user',
          account: null,
        });
      },
    );

    it('returns invalid for a wrong password', () => {
      insertUser(dbi, { username: 'admin' });

      expect(attempt('admin')).toEqual({
        kind: 'invalid',
        reason: 'wrong_password',
        account: 'admin',
      });
    });

    it('refuses an email held by two accounts even with the right password (AC-3)', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      insertUser(dbi, { username: 'first', email: 'x@y.com' });
      insertUser(dbi, { username: 'second', email: 'x@y.com' });

      expect(attempt('x@y.com', RIGHT)).toEqual({
        kind: 'invalid',
        reason: 'unknown_user',
        account: null,
      });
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

  describe('password hash upgrade on sign-in (R-HASH-3)', () => {
    const V1 = /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/;
    const storedHash = (id: string) =>
      dbi.db.select().from(users).where(eq(users.id, id)).get()?.passwordHash;
    // The real password check, not the stub: the hash column is what is under test.
    const realAttempt = (
      usernameOrEmail: string,
      password: string,
      rehash?: (password: string, storedHash: string) => string | null,
    ) =>
      checkLogin(
        { db: dbi.db, guard, verify: verifyPasswordEqualWork, ...(rehash ? { rehash } : {}) },
        { usernameOrEmail, password },
      );
    const legacyUser = () => {
      const legacy = legacyPasswordHash(RIGHT);
      const user = insertUser(dbi, { username: 'admin', passwordHash: legacy });
      return { id: user.id, legacy };
    };

    it('rewrites a legacy hash to the new format after the right password', () => {
      const { id, legacy } = legacyUser();

      expect(realAttempt('admin', RIGHT)).toMatchObject({ kind: 'ok', rehash: 'done' });

      const fresh = storedHash(id);
      expect(fresh).not.toBe(legacy);
      expect(fresh).toMatch(V1);
      expect(verifyPassword(RIGHT, fresh ?? '')).toBe(true);
    });

    it('does not rewrite the hash on the second sign-in', () => {
      const { id } = legacyUser();
      realAttempt('admin', RIGHT);
      const afterFirst = storedHash(id);

      expect(realAttempt('admin', RIGHT)).toMatchObject({ kind: 'ok', rehash: 'none' });

      expect(storedHash(id)).toBe(afterFirst);
    });

    it('does not rewrite a hash already in the new format', () => {
      const user = insertUser(dbi, { username: 'admin', password: RIGHT });
      const before = storedHash(user.id);

      expect(realAttempt('admin', RIGHT)).toMatchObject({ rehash: 'none' });

      expect(storedHash(user.id)).toBe(before);
    });

    it('leaves the hash unchanged after a wrong password', () => {
      const { id, legacy } = legacyUser();

      expect(realAttempt('admin', 'wrong')).toEqual({
        kind: 'invalid',
        reason: 'wrong_password',
        account: 'admin',
      });

      expect(storedHash(id)).toBe(legacy);
    });

    it('leaves every hash unchanged for an unknown user', () => {
      const { id, legacy } = legacyUser();

      expect(realAttempt('ghost', RIGHT)).toEqual({
        kind: 'invalid',
        reason: 'unknown_user',
        account: null,
      });

      expect(storedHash(id)).toBe(legacy);
    });

    it('does not rehash during the delay, even with the right password', () => {
      const { id, legacy } = legacyUser();
      for (let i = 0; i < 5; i++) realAttempt('admin', 'wrong');
      const rehash = vi.fn(() => 'scrypt$never');

      expect(realAttempt('admin', RIGHT, rehash)).toMatchObject({ kind: 'delayed' });

      expect(rehash).not.toHaveBeenCalled();
      expect(storedHash(id)).toBe(legacy);
    });

    it('does not call rehash for a failed sign-in', () => {
      legacyUser();
      const rehash = vi.fn(() => 'scrypt$never');

      realAttempt('admin', 'wrong', rehash);

      expect(rehash).not.toHaveBeenCalled();
    });

    it('still signs in when the rehash throws, and keeps the old hash', () => {
      const { id, legacy } = legacyUser();

      const result = realAttempt('admin', RIGHT, () => {
        throw new Error('disk full');
      });

      expect(result).toMatchObject({ kind: 'ok', user: { id }, rehash: 'failed' });
      expect(storedHash(id)).toBe(legacy);
    });

    it('lets a concurrent password change win over the rehash', () => {
      const { id } = legacyUser();
      const changed = hashPassword('changed-meanwhile');

      const result = realAttempt('admin', RIGHT, () => {
        dbi.db.update(users).set({ passwordHash: changed }).where(eq(users.id, id)).run();
        return hashPassword(RIGHT);
      });

      expect(result).toMatchObject({ kind: 'ok' });
      expect(storedHash(id)).toBe(changed);
    });
  });

  describe('delay after repeated failures (AC-7, AC-8)', () => {
    it('answers the first five failures as invalid', () => {
      insertUser(dbi, { username: 'admin' });

      for (let i = 0; i < 5; i++)
        expect(attempt('admin')).toEqual({
          kind: 'invalid',
          reason: 'wrong_password',
          account: 'admin',
        });
    });

    it('delays the sixth attempt without any password work', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 5);
      verify.mockClear();

      expect(attempt('admin')).toMatchObject({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(verify).not.toHaveBeenCalled();
    });

    it('refuses the right password during the delay', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 5);
      verify.mockClear();

      expect(attempt('admin', RIGHT)).toMatchObject({ kind: 'delayed', retryAfterSeconds: 1 });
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

      expect(attempt('admin')).toEqual({
        kind: 'invalid',
        reason: 'wrong_password',
        account: 'admin',
      });
      expect(attempt('admin')).toMatchObject({ kind: 'delayed', retryAfterSeconds: 2 });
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

      expect(attempt('admin')).toEqual({
        kind: 'invalid',
        reason: 'wrong_password',
        account: 'admin',
      });
    });

    it('starts counting again after 15 minutes without a failure', () => {
      insertUser(dbi, { username: 'admin' });
      failTimes('admin', 4);

      clock.now = T0 + 15 * 60_000;
      failTimes('admin', 4);

      expect(attempt('admin')).toEqual({
        kind: 'invalid',
        reason: 'wrong_password',
        account: 'admin',
      });
    });
  });

  describe('unknown login names (AC-10)', () => {
    it('delays an unknown name like a known one', () => {
      failTimes('ghost', 5);
      verify.mockClear();

      expect(attempt('ghost')).toMatchObject({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(verify).not.toHaveBeenCalled();
    });

    it.each(['admin', 'ghost'])('gives %j the delay of 1 then 2 seconds', name => {
      insertUser(dbi, { username: 'admin' });
      failTimes(name, 5);
      expect(attempt(name)).toMatchObject({ kind: 'delayed', retryAfterSeconds: 1 });

      clock.now = T0 + 1000;
      attempt(name);

      expect(attempt(name)).toMatchObject({ kind: 'delayed', retryAfterSeconds: 2 });
    });

    it('counts every case of an unknown username as one login (TD-SRV-018)', () => {
      failTimes('Ghost', 3);
      failTimes('GHOST', 2);

      expect(attempt('ghost')).toMatchObject({ kind: 'delayed' });
    });

    it('counts another case against the real account (TD-SRV-018)', () => {
      insertUser(dbi, { username: 'alice' });
      failTimes('ALICE', 5);

      expect(attempt('alice', RIGHT)).toMatchObject({ kind: 'delayed' });
    });

    it('does not let a padded spelling delay a real username', () => {
      insertUser(dbi, { username: 'alice' });
      failTimes(' alice', 5);

      expect(attempt('alice', RIGHT)).toMatchObject({ kind: 'ok' });
    });

    it('folds case and surrounding spaces of an unknown email into one counter', () => {
      failTimes(' ALICE@X.COM ', 3);
      failTimes('alice@x.com', 2);

      expect(attempt('Alice@x.com')).toMatchObject({ kind: 'delayed' });
    });

    it('keeps separate counters for different unknown names', () => {
      failTimes('ghost', 5);

      expect(attempt('phantom')).toEqual({
        kind: 'invalid',
        reason: 'unknown_user',
        account: null,
      });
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

      expect(attempt('x@y.com')).toMatchObject({ kind: 'delayed', retryAfterSeconds: 1 });
      expect(attempt('first', RIGHT)).toMatchObject({ kind: 'ok' });
    });
  });
});
