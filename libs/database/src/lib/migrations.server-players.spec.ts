import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';
import { serverPlayers, serverRptCursors, servers } from './schema';

describe('migration 0022_server_players', () => {
  it('creates server_players with unique (server_id, guid), cascade delete, and is idempotent', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      const now = Math.floor(Date.now() / 1000);
      instance.sqlite
        .prepare(
          `INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
           VALUES ('srv-1', 'Main', '/opt/dayz', 'profiles', 'mpmissions/dayzOffline.chernarusplus', ?, ?)`,
        )
        .run(now, now);

      const nowMs = Date.now();
      instance.sqlite
        .prepare(
          `INSERT INTO server_players (id, server_id, guid, last_name, last_ip, first_seen_at, last_seen_at)
           VALUES ('p-1', 'srv-1', '0123456789abcdef0123456789abcdef', 'Alice', '192.0.2.1', ?, ?)`,
        )
        .run(nowMs, nowMs);

      // Unique constraint on (server_id, guid)
      expect(() =>
        instance.sqlite
          .prepare(
            `INSERT INTO server_players (id, server_id, guid, last_name, last_ip, first_seen_at, last_seen_at)
             VALUES ('p-2', 'srv-1', '0123456789abcdef0123456789abcdef', 'Alice', '192.0.2.1', ?, ?)`,
          )
          .run(nowMs, nowMs),
      ).toThrow();

      // Re-running migrations is idempotent
      runMigrations(instance.sqlite);

      // Cascade delete removes server_players when server is deleted
      instance.sqlite.prepare("DELETE FROM servers WHERE id = 'srv-1'").run();
      const remaining = instance.sqlite
        .prepare("SELECT COUNT(*) AS count FROM server_players WHERE server_id = 'srv-1'")
        .get() as { count: number };
      expect(remaining.count).toBe(0);
    } finally {
      instance.close();
    }
  });
});

describe('migration 0023_player_identity', () => {
  const columns = (instance: ReturnType<typeof initDatabase>, table: string) =>
    (instance.sqlite.pragma(`table_info(${table})`) as { name: string }[]).map(c => c.name);

  const addServer = (instance: ReturnType<typeof initDatabase>) =>
    instance.sqlite
      .prepare(
        `INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
         VALUES ('srv-1', 'Main', '/opt/dayz', 'profiles', 'mpmissions/dayzOffline.chernarusplus', 1, 1)`,
      )
      .run();

  it('gives a fresh database the steam64 column and the cursor table', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      expect(columns(instance, 'server_players')).toContain('steam64');
      expect(columns(instance, 'server_rpt_cursors')).toEqual([
        'server_id',
        'file_name',
        'offset',
        'last_line_at',
      ]);
    } finally {
      instance.close();
    }
  });

  it('upgrades a database that already applied 0022 and keeps its players', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      addServer(instance);
      // Back to the state a build with 0022 only left behind.
      instance.sqlite.exec(`
        DROP TABLE server_rpt_cursors;
        ALTER TABLE server_players DROP COLUMN steam64;
        DELETE FROM _dsm_migrations WHERE id = '0023_player_identity';
        INSERT INTO server_players (id, server_id, guid, last_name, last_ip, first_seen_at, last_seen_at)
        VALUES ('p-1', 'srv-1', '0123456789abcdef0123456789abcdef', 'Alice', '192.0.2.1', 1, 1);
      `);

      runMigrations(instance.sqlite);

      expect(
        instance.sqlite.prepare('SELECT last_name, steam64 FROM server_players').all(),
      ).toEqual([{ last_name: 'Alice', steam64: null }]);
      expect(columns(instance, 'server_rpt_cursors')).toContain('offset');
    } finally {
      instance.close();
    }
  });

  it('can run again when its record is missing', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      instance.sqlite.exec("DELETE FROM _dsm_migrations WHERE id = '0023_player_identity'");

      expect(() => runMigrations(instance.sqlite)).not.toThrow();
    } finally {
      instance.close();
    }
  });

  it('deletes the cursors of a deleted server', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      addServer(instance);
      instance.sqlite.exec(
        `INSERT INTO server_rpt_cursors (server_id, file_name, "offset", last_line_at)
         VALUES ('srv-1', 'a.RPT', 10, 1)`,
      );

      instance.sqlite.exec("DELETE FROM servers WHERE id = 'srv-1'");

      expect(instance.sqlite.prepare('SELECT * FROM server_rpt_cursors').all()).toEqual([]);
    } finally {
      instance.close();
    }
  });
});

describe('player tables in the schema', () => {
  it.each([serverPlayers, serverRptCursors])('references the server it belongs to', table => {
    const [foreignKey] = getTableConfig(table).foreignKeys;

    expect(foreignKey?.reference().foreignColumns).toEqual([servers.id]);
    expect(foreignKey?.onDelete).toBe('cascade');
  });
});
