import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';
import { serverLogRetentionPolicies, servers } from './schema';

describe('migration 0024_log_retention_policies', () => {
  const addServer = (instance: ReturnType<typeof initDatabase>, id = 'srv-1') =>
    instance.sqlite
      .prepare(
        `INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
         VALUES (?, 'Main', '/opt/dayz', 'profiles', 'mpmissions/dayzOffline.chernarusplus', 1, 1)`,
      )
      .run(id);

  it('creates server_log_retention_policies with defaults, cascade delete, and idempotency', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      addServer(instance);
      const nowMs = Date.now();
      instance.sqlite
        .prepare(
          `INSERT INTO server_log_retention_policies (server_id, updated_at)
           VALUES ('srv-1', ?)`,
        )
        .run(nowMs);

      const row = instance.sqlite
        .prepare("SELECT * FROM server_log_retention_policies WHERE server_id = 'srv-1'")
        .get() as Record<string, unknown>;

      expect(row).toEqual({
        server_id: 'srv-1',
        enabled: 0,
        hot_retention_days: 7,
        archive_enabled: 1,
        archive_retention_days: 30,
        max_archive_bytes: null,
        max_crash_dumps: 5,
        run_on_stop: 1,
        daily_sweep_enabled: 1,
        last_run_at: null,
        last_run_summary_json: null,
        updated_at: nowMs,
      });

      // Re-running migrations is idempotent even if the migration record is absent.
      instance.sqlite.exec("DELETE FROM _dsm_migrations WHERE id = '0024_log_retention_policies'");
      expect(() => runMigrations(instance.sqlite)).not.toThrow();

      // Cascade delete removes the policy when its server is deleted.
      instance.sqlite.prepare("DELETE FROM servers WHERE id = 'srv-1'").run();
      const remaining = instance.sqlite
        .prepare(
          "SELECT COUNT(*) AS count FROM server_log_retention_policies WHERE server_id = 'srv-1'",
        )
        .get() as { count: number };
      expect(remaining.count).toBe(0);
    } finally {
      instance.close();
    }
  });

  it('references servers.id with ON DELETE CASCADE in Drizzle schema', () => {
    const [foreignKey] = getTableConfig(serverLogRetentionPolicies).foreignKeys;

    expect(foreignKey?.reference().foreignColumns).toEqual([servers.id]);
    expect(foreignKey?.onDelete).toBe('cascade');
  });
});
