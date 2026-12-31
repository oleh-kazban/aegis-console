import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { DEFAULT_RESTART_SCHEDULE_TIMES } from '@aegis/api-contracts';

import { initDatabase } from './db';
import { runMigrations } from './migrations';
import { serverRestartSchedules, servers } from './schema';

describe('migration 0020_server_restart_schedules', () => {
  it('creates server_restart_schedules, seeds disabled defaults for existing servers, and stays idempotent', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      // Simulate a pre-0020 database with an existing server row.
      instance.sqlite.exec(`
        DROP TABLE server_restart_schedules;
        DELETE FROM _dsm_migrations WHERE id = '0020_server_restart_schedules';
        INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
        VALUES ('srv-1', 'Existing', '/opt/dayz', 'profiles', 'mpmissions/x', 1, 1);
      `);

      runMigrations(instance.sqlite);

      const rows = instance.sqlite
        .prepare(
          'SELECT time_of_day AS timeOfDay, enabled FROM server_restart_schedules WHERE server_id = ? ORDER BY time_of_day ASC',
        )
        .all('srv-1') as { timeOfDay: string; enabled: number }[];

      expect(rows).toEqual(
        DEFAULT_RESTART_SCHEDULE_TIMES.map(timeOfDay => ({ timeOfDay, enabled: 0 })),
      );

      // Re-running migrations does not duplicate rows.
      runMigrations(instance.sqlite);
      const count = instance.sqlite
        .prepare('SELECT COUNT(*) AS count FROM server_restart_schedules WHERE server_id = ?')
        .get('srv-1') as { count: number };
      expect(count.count).toBe(DEFAULT_RESTART_SCHEDULE_TIMES.length);

      // Unique constraint prevents duplicate time_of_day for the same server.
      expect(() =>
        instance.sqlite
          .prepare(
            `INSERT INTO server_restart_schedules (id, server_id, time_of_day, enabled, created_at, updated_at)
             VALUES ('dup', 'srv-1', '06:00', 1, 1, 1)`,
          )
          .run(),
      ).toThrow();

      // Deleting the server cascades to its schedules.
      instance.sqlite.prepare('DELETE FROM servers WHERE id = ?').run('srv-1');
      const afterDelete = instance.sqlite
        .prepare('SELECT COUNT(*) AS count FROM server_restart_schedules WHERE server_id = ?')
        .get('srv-1') as { count: number };
      expect(afterDelete.count).toBe(0);
    } finally {
      instance.close();
    }
  });
});

describe('migration 0021_restart_schedule_run_state', () => {
  it('upgrades a database that has 0020 and rows without losing them', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      instance.sqlite.exec(`
        ALTER TABLE server_restart_schedules DROP COLUMN last_handled_at;
        ALTER TABLE servers DROP COLUMN pending_stop_schedule_id;
        DELETE FROM _dsm_migrations WHERE id = '0021_restart_schedule_run_state';
        INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
        VALUES ('srv-1', 'Existing', '/opt/dayz', 'profiles', 'mpmissions/x', 1, 1);
        INSERT INTO server_restart_schedules (id, server_id, time_of_day, enabled, created_at, updated_at)
        VALUES ('own', 'srv-1', '03:30', 1, 5, 6);
      `);

      runMigrations(instance.sqlite);

      expect(instance.sqlite.prepare('SELECT * FROM server_restart_schedules').all()).toEqual([
        {
          id: 'own',
          server_id: 'srv-1',
          time_of_day: '03:30',
          enabled: 1,
          created_at: 5,
          updated_at: 6,
          last_handled_at: null,
          backup_before: 0,
        },
      ]);
      expect(
        instance.sqlite
          .prepare('SELECT name, pending_stop_schedule_id AS owner FROM servers')
          .get(),
      ).toEqual({ name: 'Existing', owner: null });
    } finally {
      instance.close();
    }
  });

  it('can be applied again, and 0020 keeps the times a server already has', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      instance.sqlite.exec(`
        INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
        VALUES ('srv-1', 'Existing', '/opt/dayz', 'profiles', 'mpmissions/x', 1, 1);
        INSERT INTO server_restart_schedules (id, server_id, time_of_day, enabled, created_at, updated_at)
        VALUES ('own', 'srv-1', '03:30', 1, 5, 6);
        DELETE FROM _dsm_migrations
        WHERE id IN ('0020_server_restart_schedules', '0021_restart_schedule_run_state');
      `);

      runMigrations(instance.sqlite);

      expect(instance.sqlite.prepare('SELECT id FROM server_restart_schedules').all()).toEqual([
        { id: 'own' },
      ]);
    } finally {
      instance.close();
    }
  });
});

describe('serverRestartSchedules schema', () => {
  it('belongs to a server and is deleted with it', () => {
    const [foreignKey] = getTableConfig(serverRestartSchedules).foreignKeys;

    expect(foreignKey.onDelete).toBe('cascade');
    expect(foreignKey.reference().foreignTable).toBe(servers);
  });
});
