import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';

describe('migration 0026_server_mod_remote_checked_at', () => {
  const columns = (instance: ReturnType<typeof initDatabase>) =>
    (
      instance.sqlite.pragma('table_info(server_mods)') as {
        name: string;
        type: string;
        notnull: number;
      }[]
    ).filter(c => c.name === 'remote_checked_at');

  it('adds a nullable integer remote_checked_at column to server_mods', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      expect(columns(instance)).toEqual([
        expect.objectContaining({ name: 'remote_checked_at', type: 'INTEGER', notnull: 0 }),
      ]);
    } finally {
      instance.close();
    }
  });

  it('is idempotent when the migration record is absent and keeps the column', () => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      instance.sqlite.exec(
        "DELETE FROM _dsm_migrations WHERE id = '0026_server_mod_remote_checked_at'",
      );
      expect(() => runMigrations(instance.sqlite)).not.toThrow();
      expect(columns(instance)).toHaveLength(1);
    } finally {
      instance.close();
    }
  });
});
