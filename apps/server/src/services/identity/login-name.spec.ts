import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase, users } from '@aegis/database';

import { dropEmailIndex, insertUser } from '../../__fixtures__/users';

import { findLoginAccount, normalizeEmail } from './login-name';

describe('normalizeEmail', () => {
  it.each([
    [' A@B.com ', 'a@b.com'],
    ['Admin@DSM.Local', 'admin@dsm.local'],
    ['x@y.com', 'x@y.com'],
    ['\t Mixed@Case.IO \t', 'mixed@case.io'],
  ])('turns %j into %j', (input, expected) => {
    expect(normalizeEmail(input)).toBe(expected);
  });
});

describe('findLoginAccount (AC-2, AC-3)', () => {
  let dbi: DatabaseInstance;

  beforeEach(() => {
    dbi = initDatabase({ dbPath: ':memory:' });
  });

  afterEach(() => {
    dbi.close();
  });

  const find = (input: string) => findLoginAccount(dbi.db, input);

  describe('input with @ matches the email only', () => {
    it('matches ignoring case and surrounding spaces', () => {
      const admin = insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      expect(find(' ADMIN@Dsm.Local ').user?.id).toBe(admin.id);
    });

    it('matches a stored email that was written in another case', () => {
      const legacy = insertUser(dbi, { username: 'legacy', email: 'X@Y.com' });

      expect(find('x@y.com').user?.id).toBe(legacy.id);
    });

    it('matches a stored email with surrounding spaces', () => {
      const padded = insertUser(dbi, { username: 'padded', email: ' p@q.com ' });

      expect(find('p@q.com').user?.id).toBe(padded.id);
    });

    it('does not match a username that contains @', () => {
      insertUser(dbi, { username: 'odd@name', email: null });

      expect(find('odd@name').user).toBeUndefined();
    });

    it('finds nothing for an unknown email', () => {
      insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      expect(find('other@dsm.local').user).toBeUndefined();
    });

    it('treats an email held by two accounts as no match', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      insertUser(dbi, { username: 'first', email: 'x@y.com' });
      insertUser(dbi, { username: 'second', email: 'X@y.com' });

      expect(find('x@y.com').user).toBeUndefined();
    });

    it('treats an email held by three accounts as no match', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      for (const name of ['a', 'b', 'c']) insertUser(dbi, { username: name, email: 'x@y.com' });

      expect(find('x@y.com').user).toBeUndefined();
    });
  });

  describe('input without @ matches the username only', () => {
    it('matches the username exactly', () => {
      const admin = insertUser(dbi, { username: 'admin', email: 'admin@dsm.local' });

      expect(find('admin').user?.id).toBe(admin.id);
    });

    it.each(['Admin', 'ADMIN'])('ignores case, so %j finds admin (TD-SRV-018)', input => {
      const admin = insertUser(dbi, { username: 'admin' });

      expect(find(input).user?.id).toBe(admin.id);
    });

    it('matches only as typed when two accounts differ by case alone (TD-SRV-018)', () => {
      const lower = insertUser(dbi, { username: 'admin' });
      const upper = insertUser(dbi, { username: 'Admin' });

      expect(find('admin').user?.id).toBe(lower.id);
      expect(find('Admin').user?.id).toBe(upper.id);
      expect(find('ADMIN').user).toBeUndefined();
    });

    it('does not trim the input', () => {
      insertUser(dbi, { username: 'admin' });

      expect(find(' admin').user).toBeUndefined();
      expect(find('admin ').user).toBeUndefined();
    });

    it('does not match an email field', () => {
      dbi.db
        .insert(users)
        .values({
          id: 'u1',
          username: 'bob',
          email: 'alice',
          passwordHash: '!',
          role: 'admin',
          createdAt: new Date(),
        })
        .run();

      expect(find('alice').user).toBeUndefined();
    });

    it('still finds each account of a shared email by its username', () => {
      // Legacy data that predates the unique email index holds the same email twice.
      dropEmailIndex(dbi);
      const first = insertUser(dbi, { username: 'first', email: 'x@y.com' });
      const second = insertUser(dbi, { username: 'second', email: 'x@y.com' });

      expect(find('first').user?.id).toBe(first.id);
      expect(find('second').user?.id).toBe(second.id);
    });

    it('finds nothing for an unknown username', () => {
      expect(find('ghost').user).toBeUndefined();
    });
  });

  describe('loginKey', () => {
    it.each([
      ['  Ghost@X.com ', 'ghost@x.com'],
      ['GHOST@x.com', 'ghost@x.com'],
    ])('is the trimmed lower-cased input for the email form %j', (input, expected) => {
      expect(find(input).loginKey).toBe(expected);
    });

    it.each(['GhostName', ' ghostname ', 'ghostname'])(
      'is the lower-cased input for the username form %j',
      input => {
        expect(find(input).loginKey).toBe(input.toLowerCase());
      },
    );

    it('is also set when an account matches', () => {
      insertUser(dbi, { username: 'admin' });

      expect(find('admin').loginKey).toBe('admin');
    });
  });
});
