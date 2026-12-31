import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';
import { serverRestartSchedules, servers } from './schema';

describe('migrations 0031 and 0032 (backup retention, backup before a restart)', () => {
  it('upgrade existing rows with retention off and every switch off, and run twice', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      instance.sqlite.exec(`
        ALTER TABLE servers DROP COLUMN backup_keep_last;
        ALTER TABLE servers DROP COLUMN restart_schedule_id;
        ALTER TABLE server_restart_schedules DROP COLUMN backup_before;
        DELETE FROM _dsm_migrations WHERE id >= '0031';
        INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
        VALUES ('srv-1', 'Existing', '/opt/dayz', 'profiles', 'mpmissions/x', 1, 1);
        INSERT INTO server_restart_schedules (id, server_id, time_of_day, enabled, created_at, updated_at)
        VALUES ('own', 'srv-1', '03:30', 1, 5, 6);
      `);

      runMigrations(instance.sqlite);
      // Also when the columns are there already.
      instance.sqlite.exec("DELETE FROM _dsm_migrations WHERE id >= '0031'");
      runMigrations(instance.sqlite);

      expect(instance.db.select().from(servers).get()).toMatchObject({
        backupKeepLast: null,
        restartScheduleId: null,
      });
      expect(instance.db.select().from(serverRestartSchedules).get()).toMatchObject({
        id: 'own',
        enabled: true,
        backupBefore: false,
      });
    } finally {
      instance.close();
    }
  });
});
