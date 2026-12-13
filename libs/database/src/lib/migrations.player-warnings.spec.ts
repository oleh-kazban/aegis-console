import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';

describe('migration 0019_server_player_warning_minutes', () => {
  it('gives existing server rows the default warning times', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      // Back to the schema before 0019, with a server already stored.
      instance.sqlite.exec(`
        ALTER TABLE servers DROP COLUMN player_warning_minutes;
        DELETE FROM _dsm_migrations WHERE id = '0019_server_player_warning_minutes';
        INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
        VALUES ('old', 'Old', '/opt/dayz', 'profiles', 'mpmissions/x', 1, 1);
      `);

      runMigrations(instance.sqlite);

      expect(
        instance.sqlite.prepare('SELECT player_warning_minutes AS minutes FROM servers').all(),
      ).toEqual([{ minutes: '[30,20,15,10,5,4,3,2]' }]);
    } finally {
      instance.close();
    }
  });
});
