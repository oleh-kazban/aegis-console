import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { ensureUserEmailIndex, USER_EMAIL_INDEX } from './user-email-index';

describe('ensureUserEmailIndex (AC-5, AC-6)', () => {
  let instance: ReturnType<typeof initDatabase>;
  let sqlite: Database.Database;

  beforeEach(() => {
    instance = initDatabase({ dbPath: ':memory:' });
    sqlite = instance.sqlite;
    // Simulates a database whose start found duplicates and so has no index yet.
    sqlite.exec(`DROP INDEX IF EXISTS ${USER_EMAIL_INDEX}`);
  });

  afterEach(() => {
    instance.close();
  });

  const addUser = (username: string, email: string | null) =>
    sqlite
      .prepare(
        `INSERT INTO users (id, username, email, password_hash, role, created_at)
         VALUES (?, ?, ?, 'x', 'admin', 1)`,
      )
      .run(`id-${username}`, username, email);
  const indexExists = () =>
    sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?")
      .get(USER_EMAIL_INDEX) !== undefined;

  it('names the index idx_users_email_normalized', () => {
    expect(USER_EMAIL_INDEX).toBe('idx_users_email_normalized');
  });

  it('creates the index and reports no conflicts when no email is shared', () => {
    addUser('alice', 'alice@example.com');
    addUser('bob', 'bob@example.com');

    expect(ensureUserEmailIndex(sqlite)).toEqual({ conflicts: [] });

    expect(indexExists()).toBe(true);
  });

  it('makes the index reject an email that differs only by case and surrounding spaces', () => {
    addUser('alice', 'alice@example.com');
    ensureUserEmailIndex(sqlite);

    expect(() => addUser('bob', '  ALICE@Example.com ')).toThrow(/UNIQUE/);
  });

  it('keeps any number of accounts without an email valid', () => {
    addUser('one', null);
    addUser('two', null);

    ensureUserEmailIndex(sqlite);

    expect(() => addUser('three', null)).not.toThrow();
    expect(indexExists()).toBe(true);
  });

  it('does not throw, creates no index and lists the usernames of a duplicated email', () => {
    addUser('bob', 'x@y.com');
    addUser('alice', ' X@Y.com');
    addUser('carol', 'other@y.com');

    const result = ensureUserEmailIndex(sqlite);

    expect(result.conflicts).toEqual([['alice', 'bob']]);
    expect(indexExists()).toBe(false);
  });

  it('lists every group when several emails are shared', () => {
    addUser('a1', 'one@y.com');
    addUser('a2', 'ONE@y.com');
    addUser('b1', 'two@y.com');
    addUser('b2', 'two@y.com ');
    addUser('b3', 'Two@y.com');

    const { conflicts } = ensureUserEmailIndex(sqlite);

    expect(conflicts).toHaveLength(2);
    expect(conflicts).toContainEqual(['a1', 'a2']);
    expect(conflicts).toContainEqual(['b1', 'b2', 'b3']);
  });

  it('never returns an email address', () => {
    addUser('alice', 'secret@y.com');
    addUser('bob', 'SECRET@y.com');

    const text = JSON.stringify(ensureUserEmailIndex(sqlite));

    expect(text.toLowerCase()).not.toContain('secret');
    expect(text).not.toContain('@');
  });

  it('leaves every row untouched when it finds duplicates', () => {
    addUser('alice', 'X@y.com');
    addUser('bob', 'x@y.com');

    ensureUserEmailIndex(sqlite);

    expect(sqlite.prepare('SELECT username, email FROM users ORDER BY username').all()).toEqual([
      { username: 'alice', email: 'X@y.com' },
      { username: 'bob', email: 'x@y.com' },
    ]);
  });

  it('creates the index on a later call once the duplicate is fixed', () => {
    addUser('alice', 'x@y.com');
    addUser('bob', 'X@y.com');
    expect(ensureUserEmailIndex(sqlite).conflicts).toHaveLength(1);

    sqlite.prepare("UPDATE users SET email = 'bob@y.com' WHERE username = 'bob'").run();

    expect(ensureUserEmailIndex(sqlite)).toEqual({ conflicts: [] });
    expect(indexExists()).toBe(true);
  });

  it('is idempotent when the index already exists', () => {
    addUser('alice', 'alice@example.com');
    ensureUserEmailIndex(sqlite);

    expect(ensureUserEmailIndex(sqlite)).toEqual({ conflicts: [] });
    expect(
      sqlite
        .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'index' AND name = ?")
        .get(USER_EMAIL_INDEX),
    ).toEqual({ n: 1 });
  });
});
