import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';
import { servers } from './schema';

const COLUMNS = [
  'auto_restart',
  'start_with_aegis',
  'auto_started',
  'auto_restart_times',
  'auto_restart_due_at',
  'auto_start_problem',
];

describe('migration 0033 (unattended running)', () => {
  it('upgrades an existing server with both switches off and no state', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      // Back to the schema of the previous release, with one server in it.
      for (const column of COLUMNS) {
        instance.sqlite.exec(`ALTER TABLE servers DROP COLUMN ${column}`);
      }
      instance.sqlite.exec("DELETE FROM _dsm_migrations WHERE id = '0033_unattended_running'");
      instance.sqlite.exec(
        "INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at) VALUES ('old', 'Old', '/opt/dayz', 'profiles', 'm', 1, 1)",
      );

      runMigrations(instance.sqlite);

      expect(instance.db.select().from(servers).get()).toMatchObject({
        autoRestart: false,
        startWithAegis: false,
        autoStarted: false,
        autoRestartTimes: [],
        autoRestartDueAt: null,
        autoStartProblem: null,
      });
    } finally {
      instance.close();
    }
  });
});
