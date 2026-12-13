import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';

describe('migration 0018_server_player_message_language', () => {
  it('gives existing server rows the en-US player message language', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      // Back to the schema before 0018, with a server already stored.
      instance.sqlite.exec(`
        ALTER TABLE servers DROP COLUMN player_message_language;
        DELETE FROM _dsm_migrations WHERE id = '0018_server_player_message_language';
        INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
        VALUES ('old', 'Old', '/opt/dayz', 'profiles', 'mpmissions/x', 1, 1);
      `);

      runMigrations(instance.sqlite);

      expect(
        instance.sqlite.prepare('SELECT player_message_language AS language FROM servers').all(),
      ).toEqual([{ language: 'en-US' }]);
    } finally {
      instance.close();
    }
  });
});
