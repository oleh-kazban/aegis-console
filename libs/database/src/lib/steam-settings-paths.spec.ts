import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { migrations, runMigrations } from './migrations';
import { migrateSteamSettingsNullablePaths } from './steam-settings-paths';

// AC-1, AC-3, NFR-1: 0016 makes the three Steam paths nullable and clears the 0004 guesses.

const MIGRATION_0016_ID = '0016_steam_settings_nullable_paths';

const WIN32 = {
  cmd: 'C:\\steamcmd\\steamcmd.exe',
  workshop: 'C:\\DayZServer\\steamapps\\workshop',
  meta: 'C:\\DayZServer\\steamapps',
};
const LINUX = {
  cmd: '/usr/games/steamcmd',
  workshop: '/var/dayz/workshop',
  meta: '/var/dayz/steamapps',
};

const PATH_COLUMNS = ['steam_cmd_path', 'steam_workshop_path', 'steam_meta_path'];

interface PathRow {
  steam_cmd_path: string | null;
  steam_workshop_path: string | null;
  steam_meta_path: string | null;
}

/** A database in the 0015 state: NOT NULL path columns and the 0004 row. */
function seedPre0016(paths: { cmd: string; workshop: string; meta: string }): Database.Database {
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
  for (const migration of migrations.filter(m => m.id < MIGRATION_0016_ID)) {
    migration.up(sqlite);
    insertMigration.run(migration.id, migration.name, 1_700_000_000_000);
  }
  sqlite
    .prepare(
      `UPDATE steam_settings SET
         steam_cmd_path = ?, steam_workshop_path = ?, steam_meta_path = ?,
         auth_mode = 'account', steam_username = 'operator',
         steam_password_encrypted = 'v1:pw-cipher', branch = 'experimental',
         branch_password_encrypted = 'v1:branch-cipher', session_status = 'AUTHENTICATED',
         game_server_app_id = 1, workshop_app_id = 2, created_at = 111, updated_at = 222,
         steam_web_api_key_encrypted = 'v1:key-cipher'
       WHERE id = 'default'`,
    )
    .run(paths.cmd, paths.workshop, paths.meta);
  return sqlite;
}

const readPaths = (sqlite: Database.Database) =>
  sqlite
    .prepare(
      "SELECT steam_cmd_path, steam_workshop_path, steam_meta_path FROM steam_settings WHERE id = 'default'",
    )
    .get() as PathRow;

const readRow = (sqlite: Database.Database) =>
  sqlite.prepare("SELECT * FROM steam_settings WHERE id = 'default'").get() as Record<
    string,
    unknown
  >;

const tableInfo = (sqlite: Database.Database) =>
  sqlite.pragma('table_info(steam_settings)') as {
    name: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
  }[];

const ALL_NULL: PathRow = {
  steam_cmd_path: null,
  steam_workshop_path: null,
  steam_meta_path: null,
};

describe('Migration 0016_steam_settings_nullable_paths', () => {
  it('is registered after 0001-0015 in their original order (NFR-1)', () => {
    expect(migrations.map(m => m.id)).toEqual([
      '0001_initial_users',
      '0002_create_servers_table',
      '0003_profile_and_sessions',
      '0004_steam_settings',
      '0005_server_mods_and_steam_api_key',
      '0006_server_config_and_vault_secrets',
      '0007_server_config_editor',
      '0008_admin_only_and_relative_profile_path',
      '0009_structured_launch_options',
      '0010_server_runtime_state',
      '0011_server_pending_stop',
      '0012_server_restart_requested',
      '0013_session_refresh_rotation',
      '0014_user_email_unique',
      '0015_user_locale',
      MIGRATION_0016_ID,
      '0017_server_public_address',
      '0018_server_player_message_language',
      '0019_server_player_warning_minutes',
      '0020_server_restart_schedules',
      '0021_restart_schedule_run_state',
      '0022_server_players',
      '0023_player_identity',
      '0024_log_retention_policies',
      '0025_server_mod_keys',
      '0026_server_mod_remote_checked_at',
      '0027_server_module_settings',
      '0028_user_temporary_password',
      '0029_user_disabled',
      '0030_audit_log',
      '0031_server_backup_retention',
      '0032_scheduled_restart_backup',
      '0033_unattended_running',
    ]);
    expect(migrations.at(-1)?.name).toBeTruthy();
  });

  it('makes the three path columns nullable and keeps every other column definition', () => {
    const sqlite = seedPre0016(LINUX);
    try {
      const before = tableInfo(sqlite);

      migrateSteamSettingsNullablePaths(sqlite, { platform: 'linux', exists: () => false });

      const after = tableInfo(sqlite);
      expect(after.map(c => c.name)).toEqual(before.map(c => c.name));
      for (const column of after) {
        const original = before.find(c => c.name === column.name);
        expect(column.notnull).toBe(PATH_COLUMNS.includes(column.name) ? 0 : original?.notnull);
        expect(column.dflt_value).toBe(original?.dflt_value);
        expect(column.pk).toBe(original?.pk);
      }
    } finally {
      sqlite.close();
    }
  });

  it('keeps every non-path value of the row unchanged, including the encrypted secrets (NFR-1)', () => {
    const sqlite = seedPre0016(LINUX);
    try {
      const { steam_cmd_path, steam_workshop_path, steam_meta_path, ...before } = readRow(sqlite);

      migrateSteamSettingsNullablePaths(sqlite, { platform: 'linux', exists: () => false });

      const after = readRow(sqlite);
      expect(after).toEqual({ ...before, ...ALL_NULL });
      expect([steam_cmd_path, steam_workshop_path, steam_meta_path]).toEqual([
        LINUX.cmd,
        LINUX.workshop,
        LINUX.meta,
      ]);
    } finally {
      sqlite.close();
    }
  });

  describe('freshDatabase wiring in runMigrations (AC-1 vs AC-3)', () => {
    const migration0016 = () => {
      const entry = migrations.find(m => m.id === MIGRATION_0016_ID);
      if (!entry) throw new Error('0016 is not registered');
      return entry;
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('passes freshDatabase true on an empty database', () => {
      const up = vi.spyOn(migration0016(), 'up');
      const sqlite = new Database(':memory:');
      try {
        runMigrations(sqlite);

        expect(up).toHaveBeenCalledTimes(1);
        expect(up).toHaveBeenCalledWith(sqlite, expect.objectContaining({ freshDatabase: true }));
      } finally {
        sqlite.close();
      }
    });

    it('passes freshDatabase false on a database with earlier migrations applied', () => {
      const sqlite = seedPre0016(LINUX);
      const up = vi.spyOn(migration0016(), 'up');
      try {
        runMigrations(sqlite);

        expect(up).toHaveBeenCalledTimes(1);
        expect(up).toHaveBeenCalledWith(sqlite, expect.objectContaining({ freshDatabase: false }));
      } finally {
        sqlite.close();
      }
    });
  });

  describe('existing database (AC-3)', () => {
    it('clears each Windows guess that does not exist on disk', () => {
      const sqlite = seedPre0016(WIN32);
      try {
        migrateSteamSettingsNullablePaths(sqlite, { platform: 'win32', exists: () => false });

        expect(readPaths(sqlite)).toEqual(ALL_NULL);
      } finally {
        sqlite.close();
      }
    });

    it('clears each Linux guess that does not exist on disk', () => {
      const sqlite = seedPre0016(LINUX);
      try {
        migrateSteamSettingsNullablePaths(sqlite, { platform: 'linux', exists: () => false });

        expect(readPaths(sqlite)).toEqual(ALL_NULL);
      } finally {
        sqlite.close();
      }
    });

    it('keeps a guess that exists on disk and clears the missing ones', () => {
      const sqlite = seedPre0016(LINUX);
      try {
        migrateSteamSettingsNullablePaths(sqlite, {
          platform: 'linux',
          exists: target => target === LINUX.cmd,
        });

        expect(readPaths(sqlite)).toEqual({ ...ALL_NULL, steam_cmd_path: LINUX.cmd });
      } finally {
        sqlite.close();
      }
    });

    it('asks the disk about the guess for each column', () => {
      const sqlite = seedPre0016(WIN32);
      const asked: string[] = [];
      try {
        migrateSteamSettingsNullablePaths(sqlite, {
          platform: 'win32',
          exists: target => {
            asked.push(target);
            return target !== WIN32.meta;
          },
        });

        expect(asked).toEqual(expect.arrayContaining([WIN32.cmd, WIN32.workshop, WIN32.meta]));
        expect(readPaths(sqlite)).toEqual({
          steam_cmd_path: WIN32.cmd,
          steam_workshop_path: WIN32.workshop,
          steam_meta_path: null,
        });
      } finally {
        sqlite.close();
      }
    });

    it('keeps paths the admin changed, even when they do not exist', () => {
      const custom = {
        cmd: '/opt/steamcmd/steamcmd.sh',
        workshop: '/srv/workshop',
        meta: '/srv/steamapps',
      };
      const sqlite = seedPre0016(custom);
      try {
        migrateSteamSettingsNullablePaths(sqlite, { platform: 'linux', exists: () => false });

        expect(readPaths(sqlite)).toEqual({
          steam_cmd_path: custom.cmd,
          steam_workshop_path: custom.workshop,
          steam_meta_path: custom.meta,
        });
      } finally {
        sqlite.close();
      }
    });

    it('keeps a path that differs from the guess only by letter case', () => {
      const sqlite = seedPre0016({ ...WIN32, cmd: 'c:\\steamcmd\\steamcmd.exe' });
      try {
        migrateSteamSettingsNullablePaths(sqlite, { platform: 'win32', exists: () => false });

        expect(readPaths(sqlite).steam_cmd_path).toBe('c:\\steamcmd\\steamcmd.exe');
      } finally {
        sqlite.close();
      }
    });

    it('keeps the other platform guesses (only the current platform guess is cleared)', () => {
      const sqlite = seedPre0016(WIN32);
      try {
        migrateSteamSettingsNullablePaths(sqlite, { platform: 'linux', exists: () => false });

        expect(readPaths(sqlite)).toEqual({
          steam_cmd_path: WIN32.cmd,
          steam_workshop_path: WIN32.workshop,
          steam_meta_path: WIN32.meta,
        });
      } finally {
        sqlite.close();
      }
    });

    it('changes nothing when it runs a second time', () => {
      const sqlite = seedPre0016({ ...LINUX, workshop: '/srv/workshop' });
      try {
        const deps = { platform: 'linux' as const, exists: (t: string) => t === LINUX.meta };
        migrateSteamSettingsNullablePaths(sqlite, deps);
        const firstRow = readRow(sqlite);
        const firstInfo = tableInfo(sqlite);

        migrateSteamSettingsNullablePaths(sqlite, deps);

        expect(readRow(sqlite)).toEqual(firstRow);
        expect(tableInfo(sqlite)).toEqual(firstInfo);
        expect(readPaths(sqlite)).toEqual({
          steam_cmd_path: null,
          steam_workshop_path: '/srv/workshop',
          steam_meta_path: LINUX.meta,
        });
      } finally {
        sqlite.close();
      }
    });

    it('is applied once by runMigrations, keeps custom paths and records 0016', () => {
      const custom = { cmd: '/opt/steamcmd/steamcmd.sh', workshop: '/srv/ws', meta: '/srv/meta' };
      const sqlite = seedPre0016(custom);
      try {
        runMigrations(sqlite);
        runMigrations(sqlite);

        expect(readPaths(sqlite)).toEqual({
          steam_cmd_path: custom.cmd,
          steam_workshop_path: custom.workshop,
          steam_meta_path: custom.meta,
        });
        const applied = sqlite
          .prepare('SELECT id FROM _dsm_migrations WHERE id = ?')
          .all(MIGRATION_0016_ID);
        expect(applied).toHaveLength(1);
        expect(tableInfo(sqlite).find(c => c.name === 'steam_cmd_path')?.notnull).toBe(0);
      } finally {
        sqlite.close();
      }
    });
  });

  describe('fresh database (AC-1)', () => {
    it.each([
      ['win32', WIN32],
      ['linux', LINUX],
    ] as const)('clears the %s guesses even when they exist on disk', (platform, guesses) => {
      const sqlite = seedPre0016(guesses);
      try {
        migrateSteamSettingsNullablePaths(sqlite, { fresh: true, platform, exists: () => true });

        expect(readPaths(sqlite)).toEqual(ALL_NULL);
      } finally {
        sqlite.close();
      }
    });

    it('leaves all three paths unset after runMigrations on an empty database', () => {
      const sqlite = new Database(':memory:');
      try {
        runMigrations(sqlite);

        expect(readPaths(sqlite)).toEqual(ALL_NULL);
      } finally {
        sqlite.close();
      }
    });
  });
});
