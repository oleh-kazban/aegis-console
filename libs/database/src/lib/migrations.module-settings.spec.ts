import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { initDatabase } from './db';
import { runMigrations } from './migrations';
import { serverModuleSettings, servers } from './schema';

describe('migration 0027_server_module_settings', () => {
  type Instance = ReturnType<typeof initDatabase>;
  const addServer = (instance: Instance) =>
    instance.sqlite
      .prepare(
        `INSERT INTO servers (id, name, install_path, profile_path, mission_path, created_at, updated_at)
         VALUES ('srv-1', 'Main', '/opt/dayz', 'profiles', 'mpmissions/dayzOffline.chernarusplus', 1, 1)`,
      )
      .run();
  const addState = (instance: Instance, serverId: string, state: string) =>
    instance.sqlite
      .prepare(
        `INSERT INTO server_module_settings (server_id, module_id, state) VALUES (?, 'm', ?)`,
      )
      .run(serverId, state);
  const rows = (instance: Instance) =>
    instance.sqlite.prepare('SELECT * FROM server_module_settings').all();
  const withDb = (run: (instance: Instance) => void) => {
    const instance = initDatabase({ dbPath: ':memory:' });
    try {
      run(instance);
    } finally {
      instance.close();
    }
  };

  it('adds an empty table to an installation with servers, so every module is in auto', () =>
    withDb(instance => {
      addServer(instance);
      instance.sqlite.exec('DROP TABLE server_module_settings');
      instance.sqlite.exec("DELETE FROM _dsm_migrations WHERE id = '0027_server_module_settings'");

      runMigrations(instance.sqlite);

      expect(rows(instance)).toEqual([]);
      expect(instance.sqlite.prepare('SELECT id FROM servers').all()).toEqual([{ id: 'srv-1' }]);
    }));

  it('is idempotent when the migration record is absent', () =>
    withDb(instance => {
      addServer(instance);
      addState(instance, 'srv-1', 'off');
      instance.sqlite.exec("DELETE FROM _dsm_migrations WHERE id = '0027_server_module_settings'");

      runMigrations(instance.sqlite);

      expect(rows(instance)).toHaveLength(1);
    }));

  it('keeps one state per server and module, only on or off, for existing servers', () =>
    withDb(instance => {
      addServer(instance);
      expect(() => addState(instance, 'srv-1', 'auto')).toThrow(/CHECK/);
      expect(() => addState(instance, 'missing', 'on')).toThrow(/FOREIGN KEY/);
      addState(instance, 'srv-1', 'on');
      expect(() => addState(instance, 'srv-1', 'off')).toThrow(/UNIQUE/);
    }));

  it('references servers.id with ON DELETE CASCADE in the Drizzle schema', () => {
    const [foreignKey] = getTableConfig(serverModuleSettings).foreignKeys;

    expect(foreignKey?.reference().foreignColumns).toEqual([servers.id]);
    expect(foreignKey?.onDelete).toBe('cascade');
  });

  it('deletes the states with their server', () =>
    withDb(instance => {
      addServer(instance);
      addState(instance, 'srv-1', 'on');

      instance.sqlite.prepare("DELETE FROM servers WHERE id = 'srv-1'").run();

      expect(rows(instance)).toEqual([]);
    }));
});
