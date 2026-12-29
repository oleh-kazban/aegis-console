import Database from 'better-sqlite3';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { migrations, runMigrations } from './migrations';
import { users } from './schema';

// R-LNG-1 (docs-internal/product/translations.md): 0015_user_locale adds a nullable users.locale column.

const MIGRATION_0015_ID = '0015_user_locale';

function seedPre0015(): Database.Database {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _dsm_migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);
  const insertMigration = sqlite.prepare(
    'INSERT INTO _dsm_migrations (id, name, applied_at) VALUES (?, ?, ?)',
  );
  for (const migration of migrations.filter(m => m.id < MIGRATION_0015_ID)) {
    migration.up(sqlite);
    insertMigration.run(migration.id, migration.name, 1_700_000_000_000);
  }
  return sqlite;
}

const addUser = (sqlite: Database.Database, username: string) =>
  sqlite
    .prepare(
      `INSERT INTO users (id, username, password_hash, role, created_at)
       VALUES (?, ?, 'x', 'admin', 1)`,
    )
    .run(`id-${username}`, username);

const localeColumn = (sqlite: Database.Database) =>
  (sqlite.pragma('table_info(users)') as { name: string; type: string; notnull: number }[]).find(
    column => column.name === 'locale',
  );

describe('Database Migrations — 0015_user_locale (R-LNG-1)', () => {
  it('is registered after 0014, with a name', () => {
    const index = migrations.findIndex(m => m.id === MIGRATION_0015_ID);

    expect(migrations[index]?.name).toBeTruthy();
    expect(migrations[index - 1]?.id).toBe('0014_user_email_unique');
  });

  it('adds a nullable text locale column to users', () => {
    const sqlite = seedPre0015();
    try {
      runMigrations(sqlite);

      expect(localeColumn(sqlite)).toMatchObject({ type: 'TEXT', notnull: 0 });
    } finally {
      sqlite.close();
    }
  });

  it('reads existing users as null', () => {
    const sqlite = seedPre0015();
    try {
      addUser(sqlite, 'alice');

      runMigrations(sqlite);

      expect(sqlite.prepare('SELECT locale FROM users WHERE username = ?').get('alice')).toEqual({
        locale: null,
      });
    } finally {
      sqlite.close();
    }
  });

  it('is idempotent when run again', () => {
    const sqlite = seedPre0015();
    try {
      runMigrations(sqlite);
      const migration = migrations.find(m => m.id === MIGRATION_0015_ID);

      expect(() => migration?.up(sqlite)).not.toThrow();
      expect(localeColumn(sqlite)).toBeDefined();
    } finally {
      sqlite.close();
    }
  });

  it('declares a nullable locale column in the drizzle schema', () => {
    const column = getTableConfig(users).columns.find(c => c.name === 'locale');

    expect(column).toBeDefined();
    expect(column?.notNull).toBe(false);
  });

  it('stores and clears a locale on a fresh database', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      addUser(instance.sqlite, 'bob');
      const select = instance.sqlite.prepare('SELECT locale FROM users WHERE username = ?');

      instance.sqlite.prepare("UPDATE users SET locale = 'uk-UA' WHERE username = 'bob'").run();
      expect(select.get('bob')).toEqual({ locale: 'uk-UA' });

      instance.sqlite.prepare("UPDATE users SET locale = NULL WHERE username = 'bob'").run();
      expect(select.get('bob')).toEqual({ locale: null });
    } finally {
      instance.close();
    }
  });
});
