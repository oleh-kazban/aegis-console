import type Database from 'better-sqlite3';
import crypto from 'node:crypto';

import {
  DEFAULT_RESTART_SCHEDULE_TIMES,
  EMPTY_LAUNCH_OPTIONS,
  LAUNCH_CPU_COUNT_RANGE,
  LAUNCH_FPS_RANGE,
  type LaunchOptionsDto,
} from '@aegis/api-contracts';

import { decryptVaultSecret, encryptVaultSecret, resolveVaultKey, verifyVaultKey } from './crypto';
import { copyDatabase, newestUsableCopy, pruneCopies } from './db-backup';
import { migrateSteamSettingsNullablePaths } from './steam-settings-paths';
import { ensureUserEmailIndex } from './user-email-index';

export interface MigrationOptions {
  vaultKeyDir?: string;
  /** Set by `runMigrations` when no migration was applied before; callers leave it out. */
  freshDatabase?: boolean;
  /** Folder for the copy taken before an upgrade; without it no copy is made. */
  backupDir?: string;
}

export interface MigrationResult {
  backup?: { path: string; warnings: string[] };
}

export interface DsmMigration {
  id: string;
  name: string;
  up: (sqlite: Database.Database, options?: MigrationOptions) => void;
}

const SERVER_CONFIG_MIGRATION_COLUMNS: readonly [string, string][] = [
  ['max_players', 'INTEGER NOT NULL DEFAULT 60'],
  ['rcon_ip', "TEXT NOT NULL DEFAULT '127.0.0.1'"],
  ['rcon_password_encrypted', 'TEXT'],
];

const SERVER_RUNTIME_COLUMNS: readonly [string, string][] = [
  ['process_pid', 'INTEGER'],
  ['process_start_token', 'TEXT'],
  ['process_started_at', 'INTEGER'],
  ['last_exit_reason', 'TEXT'],
  ['last_exit_code', 'INTEGER'],
  ['last_exit_signal', 'TEXT'],
  ['last_exit_at', 'INTEGER'],
];

const SERVER_PENDING_STOP_COLUMNS: readonly [string, string][] = [
  ['pending_stop_at', 'INTEGER'],
  ['pending_stop_requested_at', 'INTEGER'],
];

function addMissingServerColumns(
  sqlite: Database.Database,
  definitions: readonly [string, string][],
): void {
  const existing = new Set(
    (sqlite.pragma('table_info(servers)') as { name: string }[]).map(column => column.name),
  );
  for (const [columnName, columnDef] of definitions) {
    if (!existing.has(columnName)) {
      sqlite.exec(`ALTER TABLE servers ADD COLUMN ${columnName} ${columnDef};`);
    }
  }
}

function ensureServerConfigColumns(sqlite: Database.Database): void {
  addMissingServerColumns(sqlite, SERVER_CONFIG_MIGRATION_COLUMNS);
}

function backfillLegacyRconSecrets(sqlite: Database.Database, options?: MigrationOptions): void {
  const legacyRows = sqlite
    .prepare(
      "SELECT id, rcon_password FROM servers WHERE rcon_password IS NOT NULL AND trim(rcon_password) != '' AND rcon_password_encrypted IS NULL",
    )
    .all() as { id: string; rcon_password: string }[];

  if (legacyRows.length === 0) {
    return;
  }

  const vaultKey = resolveVaultKey(options?.vaultKeyDir);
  if (!verifyVaultKey(vaultKey)) {
    throw new Error('Vault key verification failed while migrating legacy RCON passwords');
  }

  const updateStmt = sqlite.prepare(
    'UPDATE servers SET rcon_password_encrypted = ?, rcon_password = NULL WHERE id = ?',
  );

  for (const row of legacyRows) {
    const encrypted = encryptVaultSecret(row.rcon_password, vaultKey);
    if (decryptVaultSecret(encrypted, vaultKey) !== row.rcon_password) {
      throw new Error(`Encrypted RCON secret verification failed for server '${row.id}'`);
    }
    updateStmt.run(encrypted, row.id);
  }
}

type BooleanLaunchOption = Exclude<keyof LaunchOptionsDto, 'cpuCount' | 'limitFPS'>;

const LEGACY_BOOLEAN_LAUNCH_FLAGS: Readonly<Record<string, BooleanLaunchOption | undefined>> = {
  '-dologs': 'doLogs',
  '-adminlog': 'adminLog',
  '-netlog': 'netLog',
  '-freezecheck': 'freezeCheck',
  '-filepatching': 'filePatching',
  '-scriptdebug=true': 'scriptDebug',
};

const LEGACY_NUMERIC_LAUNCH_FLAGS: Readonly<
  Record<string, { key: 'cpuCount' | 'limitFPS'; min: number; max: number } | undefined>
> = {
  '-cpucount': { key: 'cpuCount', ...LAUNCH_CPU_COUNT_RANGE },
  '-limitfps': { key: 'limitFPS', ...LAUNCH_FPS_RANGE },
};

export interface LegacyLaunchParametersConversion {
  options: LaunchOptionsDto;
  droppedTokens: string[];
}

/**
 * Converts a legacy free-text `launch_parameters` value (pre DSM-00125) into structured launch
 * options. Recognition is case-insensitive; tokens that do not map to a supported option
 * (including DSM-managed flags such as `-config=`, `-port=`, `-mod=`) are dropped.
 */
export function convertLegacyLaunchParameters(
  text: string | null | undefined,
): LegacyLaunchParametersConversion {
  const options: LaunchOptionsDto = { ...EMPTY_LAUNCH_OPTIONS };
  const droppedTokens: string[] = [];

  for (const token of (text ?? '').split(/\s+/).filter(Boolean)) {
    const lower = token.toLowerCase();
    const booleanKey = LEGACY_BOOLEAN_LAUNCH_FLAGS[lower];
    if (booleanKey) {
      options[booleanKey] = true;
      continue;
    }

    const [flag, value] = lower.split('=', 2);
    const numeric = LEGACY_NUMERIC_LAUNCH_FLAGS[flag];
    const parsed = value !== undefined && /^\d+$/.test(value) ? Number(value) : Number.NaN;
    if (numeric && parsed >= numeric.min && parsed <= numeric.max) {
      options[numeric.key] = parsed;
      continue;
    }

    droppedTokens.push(token);
  }

  return { options, droppedTokens };
}

function migrateLegacyLaunchParameters(sqlite: Database.Database): void {
  const columns = new Set(
    (sqlite.pragma('table_info(servers)') as { name: string }[]).map(column => column.name),
  );

  if (!columns.has('launch_options')) {
    sqlite.exec(`ALTER TABLE servers ADD COLUMN launch_options TEXT NOT NULL DEFAULT '{}';`);
  }
  if (!columns.has('launch_parameters')) {
    return;
  }

  const rows = sqlite.prepare('SELECT id, launch_parameters FROM servers').all() as {
    id: string;
    launch_parameters: string | null;
  }[];
  const update = sqlite.prepare('UPDATE servers SET launch_options = ? WHERE id = ?');

  for (const row of rows) {
    const { options, droppedTokens } = convertLegacyLaunchParameters(row.launch_parameters);
    update.run(JSON.stringify(options), row.id);
    if (droppedTokens.length > 0) {
      console.warn(
        `[migration 0009] Server '${row.id}': dropped unsupported launch parameters: ${droppedTokens.join(' ')}`,
      );
    }
  }

  sqlite.exec('ALTER TABLE servers DROP COLUMN launch_parameters;');
}

export const migrations: DsmMigration[] = [
  {
    id: '0001_initial_users',
    name: 'Create users table and indexes',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          email TEXT,
          role TEXT NOT NULL DEFAULT 'admin',
          created_at INTEGER NOT NULL,
          last_login_at INTEGER
        );
      `);

      // Ensure backward-compatibility if an existing database was created with earlier schema
      const columns = sqlite.pragma('table_info(users)') as { name: string }[];
      const columnNames = new Set(columns.map(c => c.name));

      if (!columnNames.has('email')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN email TEXT;');
      }
      if (!columnNames.has('last_login_at')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN last_login_at INTEGER;');
      }
      if (!columnNames.has('role')) {
        sqlite.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';");
      }
    },
  },
  {
    id: '0002_create_servers_table',
    name: 'Create servers table for multi-server management',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS servers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          description TEXT,
          status TEXT NOT NULL DEFAULT 'stopped',
          install_path TEXT NOT NULL,
          profile_path TEXT NOT NULL,
          mission_path TEXT NOT NULL,
          game_port INTEGER NOT NULL DEFAULT 2302,
          query_port INTEGER NOT NULL DEFAULT 27016,
          rcon_port INTEGER NOT NULL DEFAULT 2310,
          rcon_password TEXT,
          launch_parameters TEXT,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: '0003_profile_and_sessions',
    name: 'Add operator profile fields and sessions table',
    up: (sqlite: Database.Database) => {
      // 1. Additive columns for users
      const columns = sqlite.pragma('table_info(users)') as { name: string }[];
      const names = new Set(columns.map(c => c.name));

      if (!names.has('display_name')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN display_name TEXT;');
      }
      if (!names.has('timezone')) {
        sqlite.exec("ALTER TABLE users ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC';");
      }
      if (!names.has('time_format')) {
        sqlite.exec("ALTER TABLE users ADD COLUMN time_format TEXT NOT NULL DEFAULT '24h';");
      }

      // 2. Create stateful sessions table with indexes
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_agent TEXT,
          ip_address TEXT,
          last_active_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
      `);
    },
  },
  {
    id: '0004_steam_settings',
    name: 'Create steam_settings singleton table and default row',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS steam_settings (
          id TEXT PRIMARY KEY,
          steam_cmd_path TEXT NOT NULL,
          steam_workshop_path TEXT NOT NULL,
          steam_meta_path TEXT NOT NULL,
          auth_mode TEXT NOT NULL DEFAULT 'anonymous',
          steam_username TEXT,
          steam_password_encrypted TEXT,
          game_server_app_id INTEGER NOT NULL DEFAULT 223350,
          workshop_app_id INTEGER NOT NULL DEFAULT 221100,
          branch TEXT NOT NULL DEFAULT 'public',
          branch_password_encrypted TEXT,
          session_status TEXT NOT NULL DEFAULT 'UNAUTHENTICATED',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        -- Self-heal any legacy millisecond timestamps inserted by earlier builds
        UPDATE steam_settings
        SET created_at = CAST(created_at / 1000 AS INTEGER),
            updated_at = CAST(updated_at / 1000 AS INTEGER)
        WHERE created_at > 10000000000;
      `);

      const existing = sqlite.prepare('SELECT id FROM steam_settings WHERE id = ?').get('default');

      if (!existing) {
        const now = Math.floor(Date.now() / 1000);
        const defaultCmd =
          process.platform === 'win32' ? 'C:\\steamcmd\\steamcmd.exe' : '/usr/games/steamcmd';
        const defaultWorkshop =
          process.platform === 'win32'
            ? 'C:\\DayZServer\\steamapps\\workshop'
            : '/var/dayz/workshop';
        const defaultMeta =
          process.platform === 'win32' ? 'C:\\DayZServer\\steamapps' : '/var/dayz/steamapps';

        sqlite
          .prepare(
            `
            INSERT INTO steam_settings (
              id,
              steam_cmd_path,
              steam_workshop_path,
              steam_meta_path,
              auth_mode,
              game_server_app_id,
              workshop_app_id,
              branch,
              session_status,
              created_at,
              updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          )
          .run(
            'default',
            defaultCmd,
            defaultWorkshop,
            defaultMeta,
            'anonymous',
            223350,
            221100,
            'public',
            'UNAUTHENTICATED',
            now,
            now,
          );
      }
    },
  },
  {
    id: '0005_server_mods_and_steam_api_key',
    name: 'Add steam_web_api_key_encrypted column and server_mods table',
    up: (sqlite: Database.Database) => {
      const steamCols = sqlite.pragma('table_info(steam_settings)') as { name: string }[];
      const steamColNames = new Set(steamCols.map(c => c.name));

      if (!steamColNames.has('steam_web_api_key_encrypted')) {
        sqlite.exec('ALTER TABLE steam_settings ADD COLUMN steam_web_api_key_encrypted TEXT;');
      }

      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_mods (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          source_type TEXT NOT NULL DEFAULT 'workshop',
          load_target TEXT NOT NULL DEFAULT 'client_server',
          workshop_id TEXT,
          folder_name TEXT NOT NULL,
          name TEXT NOT NULL,
          size_bytes INTEGER,
          remote_updated_at INTEGER,
          synced_workshop_updated_at INTEGER,
          last_synced_at INTEGER,
          enabled INTEGER NOT NULL DEFAULT 1,
          load_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_server_mods_server_order
          ON server_mods(server_id, load_order);

        CREATE UNIQUE INDEX IF NOT EXISTS uq_server_mods_server_workshop
          ON server_mods(server_id, workshop_id)
          WHERE workshop_id IS NOT NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS uq_server_mods_server_folder
          ON server_mods(server_id, lower(folder_name))
          WHERE folder_name != '';
      `);
    },
  },
  {
    id: '0006_server_config_and_vault_secrets',
    name: 'Add server config fields and backfill encrypted RCON secrets',
    up: (sqlite: Database.Database, options?: MigrationOptions) => {
      ensureServerConfigColumns(sqlite);
      backfillLegacyRconSecrets(sqlite, options);
    },
  },
  {
    id: '0007_server_config_editor',
    name: 'Create config edit lock and config revision tables',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS config_edit_locks (
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          file_kind TEXT NOT NULL,
          session_token TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          acquired_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          PRIMARY KEY (server_id, file_kind)
        );

        CREATE TABLE IF NOT EXISTS server_config_revisions (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          file_kind TEXT NOT NULL,
          content TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          source TEXT NOT NULL,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_server_config_revisions_server_kind_created
          ON server_config_revisions(server_id, file_kind, created_at DESC);
      `);
    },
  },
  {
    id: '0008_admin_only_and_relative_profile_path',
    name: 'Normalize user roles to admin and server profile paths to the relative profiles directory',
    up: (sqlite: Database.Database) => {
      sqlite.exec("UPDATE users SET role = 'admin' WHERE role != 'admin';");
      sqlite.exec("UPDATE servers SET profile_path = 'profiles' WHERE profile_path != 'profiles';");
    },
  },
  {
    id: '0009_structured_launch_options',
    name: 'Replace free-text launch_parameters with structured launch_options JSON',
    up: migrateLegacyLaunchParameters,
  },
  {
    id: '0010_server_runtime_state',
    name: 'Track the running server process and the reason it last exited',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, SERVER_RUNTIME_COLUMNS);
      // Status was never driven by a real process before DSM-00162: reset stale active states.
      sqlite.exec(
        "UPDATE servers SET status = 'stopped' WHERE status IN ('starting', 'running', 'stopping');",
      );
    },
  },
  {
    id: '0011_server_pending_stop',
    name: 'Persist a delayed graceful stop so it survives a DSM restart',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, SERVER_PENDING_STOP_COLUMNS);
    },
  },
  {
    id: '0012_server_restart_requested',
    name: 'Persist a requested restart so it survives a DSM restart',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [['restart_requested', 'INTEGER NOT NULL DEFAULT 0']]);
    },
  },
  {
    id: '0013_session_refresh_rotation',
    name: 'Track the current and previous refresh token of a session',
    up: (sqlite: Database.Database) => {
      const names = new Set(
        (sqlite.pragma('table_info(sessions)') as { name: string }[]).map(c => c.name),
      );
      for (const [column, type] of [
        ['refresh_jti', 'TEXT'],
        ['previous_refresh_jti', 'TEXT'],
        ['refresh_rotated_at', 'INTEGER'],
      ]) {
        if (!names.has(column)) {
          sqlite.exec(`ALTER TABLE sessions ADD COLUMN ${column} ${type};`);
        }
      }
      // Rows without an identifier can never match a refresh token.
      sqlite.exec('DELETE FROM sessions WHERE refresh_jti IS NULL;');
    },
  },
  {
    id: '0014_user_email_unique',
    name: 'Keep one account per email address',
    // Duplicates leave the index out and the start going; prepareIdentity reports and retries.
    up: sqlite => {
      ensureUserEmailIndex(sqlite);
    },
  },
  {
    id: '0015_user_locale',
    name: 'Add the operator interface language',
    up: sqlite => {
      const columns = sqlite.pragma('table_info(users)') as { name: string }[];
      if (!columns.some(c => c.name === 'locale')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN locale TEXT;');
      }
    },
  },
  {
    id: '0016_steam_settings_nullable_paths',
    name: 'Allow unset Steam paths and clear the guessed defaults',
    up: (sqlite, options) =>
      migrateSteamSettingsNullablePaths(sqlite, { fresh: options?.freshDatabase }),
  },
  {
    id: '0017_server_public_address',
    name: 'Add the address players connect to',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [['public_address', 'TEXT']]);
    },
  },
  {
    id: '0018_server_player_message_language',
    name: 'Add the language of in-game player messages',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [
        ['player_message_language', "TEXT NOT NULL DEFAULT 'en-US'"],
      ]);
    },
  },
  {
    id: '0019_server_player_warning_minutes',
    name: 'Add the player warning times',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [
        ['player_warning_minutes', "TEXT NOT NULL DEFAULT '[30,20,15,10,5,4,3,2]'"],
      ]);
    },
  },
  {
    id: '0020_server_restart_schedules',
    name: 'Create server_restart_schedules table and seed disabled defaults',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_restart_schedules (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          time_of_day TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uidx_server_restart_schedules_server_time
          ON server_restart_schedules(server_id, time_of_day);
      `);

      const existingServers = sqlite.prepare('SELECT id FROM servers').all() as { id: string }[];
      const countForServer = sqlite.prepare(
        'SELECT COUNT(*) AS count FROM server_restart_schedules WHERE server_id = ?',
      );
      const insertSchedule = sqlite.prepare(`
        INSERT OR IGNORE INTO server_restart_schedules (
          id, server_id, time_of_day, enabled, created_at, updated_at
        ) VALUES (?, ?, ?, 0, ?, ?)
      `);
      const nowSec = Math.floor(Date.now() / 1000);

      for (const { id: serverId } of existingServers) {
        const row = countForServer.get(serverId) as { count: number };
        if (row.count === 0) {
          for (const timeOfDay of DEFAULT_RESTART_SCHEDULE_TIMES) {
            insertSchedule.run(crypto.randomUUID(), serverId, timeOfDay, nowSec, nowSec);
          }
        }
      }
    },
  },
  {
    id: '0021_restart_schedule_run_state',
    name: 'Remember handled restart runs and the schedule behind a pending stop',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [['pending_stop_schedule_id', 'TEXT']]);
      const columns = sqlite.pragma('table_info(server_restart_schedules)') as { name: string }[];
      if (!columns.some(column => column.name === 'last_handled_at')) {
        sqlite.exec('ALTER TABLE server_restart_schedules ADD COLUMN last_handled_at INTEGER;');
      }
    },
  },
  {
    id: '0022_server_players',
    name: 'Persist seen players per server for offline lookup and moderation',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_players (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          guid TEXT NOT NULL,
          last_name TEXT NOT NULL,
          last_ip TEXT NOT NULL,
          first_seen_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uidx_server_players_server_guid
          ON server_players (server_id, guid);
        CREATE INDEX IF NOT EXISTS idx_server_players_server_last_seen
          ON server_players (server_id, last_seen_at DESC);
      `);
    },
  },
  {
    id: '0023_player_identity',
    name: 'Store the Steam64 of seen players and how far each RPT log was read',
    up: (sqlite: Database.Database) => {
      const columns = sqlite.pragma('table_info(server_players)') as { name: string }[];
      if (!columns.some(column => column.name === 'steam64')) {
        sqlite.exec('ALTER TABLE server_players ADD COLUMN steam64 TEXT;');
      }
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_rpt_cursors (
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          file_name TEXT NOT NULL,
          "offset" INTEGER NOT NULL,
          last_line_at INTEGER NOT NULL,
          PRIMARY KEY (server_id, file_name)
        );
      `);
    },
  },
  {
    id: '0024_log_retention_policies',
    name: 'Add per-server DayZ log retention and archiving policy table',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_log_retention_policies (
          server_id TEXT PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0,
          hot_retention_days INTEGER NOT NULL DEFAULT 7,
          archive_enabled INTEGER NOT NULL DEFAULT 1,
          archive_retention_days INTEGER DEFAULT 30,
          max_archive_bytes INTEGER,
          max_crash_dumps INTEGER NOT NULL DEFAULT 5,
          run_on_stop INTEGER NOT NULL DEFAULT 1,
          daily_sweep_enabled INTEGER NOT NULL DEFAULT 1,
          last_run_at INTEGER,
          last_run_summary_json TEXT,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: '0025_server_mod_keys',
    name: 'Track .bikey signature files copied by Aegis per server mod',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_mod_keys (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          mod_id TEXT NOT NULL REFERENCES server_mods(id) ON DELETE CASCADE,
          key_file_name TEXT NOT NULL,
          key_file_name_lower TEXT NOT NULL,
          source_rel_path TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          copied_at INTEGER NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uidx_server_mod_keys_server_mod_file
          ON server_mod_keys (server_id, mod_id, key_file_name_lower);
        CREATE INDEX IF NOT EXISTS idx_server_mod_keys_server_file
          ON server_mod_keys (server_id, key_file_name_lower);
      `);
    },
  },
  {
    id: '0026_server_mod_remote_checked_at',
    name: 'Record when Steam last reported the Workshop metadata of each server mod',
    up: (sqlite: Database.Database) => {
      const columns = sqlite.pragma('table_info(server_mods)') as { name: string }[];
      if (!columns.some(column => column.name === 'remote_checked_at')) {
        sqlite.exec('ALTER TABLE server_mods ADD COLUMN remote_checked_at INTEGER;');
      }
    },
  },
  {
    id: '0027_server_module_settings',
    name: 'Store the per-server module On/Off overrides',
    up: (sqlite: Database.Database) => {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS server_module_settings (
          server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
          module_id TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('on','off')),
          PRIMARY KEY (server_id, module_id)
        );
      `);
    },
  },
  {
    id: '0028_user_temporary_password',
    name: 'Mark accounts that must replace a temporary password',
    up: (sqlite: Database.Database) => {
      const columns = sqlite.pragma('table_info(users)') as { name: string }[];
      if (!columns.some(column => column.name === 'must_change_password')) {
        sqlite.exec(
          'ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;',
        );
      }
    },
  },
  {
    id: '0029_user_disabled',
    name: 'Allow root to disable an account',
    up: (sqlite: Database.Database) => {
      const columns = sqlite.pragma('table_info(users)') as { name: string }[];
      if (!columns.some(column => column.name === 'disabled')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;');
      }
    },
  },
  {
    id: '0030_audit_log',
    name: 'Add the audit log',
    up: (sqlite: Database.Database) => {
      // No foreign keys: records outlive the accounts and servers they name.
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS audit_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          at INTEGER NOT NULL,
          first_at INTEGER NOT NULL,
          action TEXT NOT NULL,
          actor_type TEXT NOT NULL CHECK (actor_type IN ('user','system','none')),
          actor TEXT,
          server_id TEXT,
          server_name TEXT,
          target TEXT,
          client_address TEXT,
          attempts INTEGER NOT NULL DEFAULT 1,
          details TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log (at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log (actor_type, actor, at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_log_server ON audit_log (server_id, at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log (action, at DESC);
      `);
    },
  },
  {
    id: '0031_server_backup_retention',
    name: 'Add the per-server backup retention',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [['backup_keep_last', 'INTEGER']]);
    },
  },
  {
    id: '0032_scheduled_restart_backup',
    name: 'Back up during a scheduled restart',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [['restart_schedule_id', 'TEXT']]);
      const columns = sqlite.pragma('table_info(server_restart_schedules)') as { name: string }[];
      if (!columns.some(column => column.name === 'backup_before')) {
        sqlite.exec(
          'ALTER TABLE server_restart_schedules ADD COLUMN backup_before INTEGER NOT NULL DEFAULT 0;',
        );
      }
    },
  },
  {
    id: '0033_unattended_running',
    name: 'Restart a crashed server and start servers with Aegis',
    up: (sqlite: Database.Database) => {
      addMissingServerColumns(sqlite, [
        ['auto_restart', 'INTEGER NOT NULL DEFAULT 0'],
        ['start_with_aegis', 'INTEGER NOT NULL DEFAULT 0'],
        ['auto_started', 'INTEGER NOT NULL DEFAULT 0'],
        ['auto_restart_times', "TEXT NOT NULL DEFAULT '[]'"],
        ['auto_restart_due_at', 'INTEGER'],
        ['auto_start_problem', 'TEXT'],
      ]);
    },
  },
];

export type SchemaState = 'current' | 'older' | 'newer';

/** How the database compares with this build. Reads only. */
export function schemaState(sqlite: Database.Database): SchemaState {
  const table = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_dsm_migrations'")
    .get();
  if (!table) return 'older';
  const rows = sqlite.prepare('SELECT id FROM _dsm_migrations').all() as { id: string }[];
  const applied = new Set(rows.map(row => row.id));
  const known = new Set(migrations.map(migration => migration.id));
  if (rows.some(row => !known.has(row.id))) return 'newer';
  return migrations.some(migration => !applied.has(migration.id)) ? 'older' : 'current';
}

function newerDatabaseError(dbPath: string, backupDir: string | undefined): Error {
  const prefix = `The database ${dbPath} was upgraded by a newer Aegis. This version cannot open it.`;
  if (!backupDir) {
    return new Error(`${prefix} Update Aegis, or restore a copy made before the upgrade.`);
  }
  const copy = newestUsableCopy(backupDir, new Set(migrations.map(m => m.id)));
  return new Error(
    copy
      ? `${prefix} Update Aegis, or restore the copy made before the upgrade: ${copy}.`
      : `${prefix} Update Aegis, or restore a copy made before the upgrade. No usable copy was found in ${backupDir}.`,
  );
}

export function runMigrations(
  sqlite: Database.Database,
  options?: MigrationOptions,
): MigrationResult {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _dsm_migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  let running: string | undefined;
  let copy: string | undefined;

  // Wrap migration discovery and execution in an IMMEDIATE transaction
  // to acquire SQLite write lock upfront and serialize concurrent process startup.
  const executeMigrations = sqlite.transaction(() => {
    const appliedRows = sqlite.prepare('SELECT id FROM _dsm_migrations').all() as { id: string }[];
    const appliedIds = new Set(appliedRows.map(r => r.id));
    const runOptions = { ...options, freshDatabase: appliedIds.size === 0 };
    const knownIds = new Set(migrations.map(m => m.id));
    if (appliedRows.some(row => !knownIds.has(row.id))) {
      throw newerDatabaseError(sqlite.name, options?.backupDir);
    }

    const pending = migrations.filter(migration => !appliedIds.has(migration.id));
    const newestApplied = [...appliedIds].sort((a, b) => a.localeCompare(b)).at(-1);
    if (options?.backupDir && !sqlite.memory && newestApplied && pending.length > 0) {
      copy = copyDatabase(sqlite.name, options.backupDir, newestApplied);
    }

    for (const migration of pending) {
      running = migration.id;
      migration.up(sqlite, runOptions);
      sqlite
        .prepare('INSERT INTO _dsm_migrations (id, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.id, migration.name, Date.now());
    }
  });

  try {
    executeMigrations.immediate();
  } catch (cause) {
    if (!running) throw cause;
    const reason = cause instanceof Error ? cause.message : String(cause);
    const advice = copy
      ? ` A copy of the database is at ${copy}. Start the previous Aegis version again and report this error.`
      : '';
    throw new Error(
      `Database migration ${running} failed: ${reason}. No migration of this start was applied.${advice}`,
      { cause },
    );
  }

  // Only after the commit: a failing upgrade removes no earlier copy.
  if (!copy || !options?.backupDir) return {};
  return { backup: { path: copy, warnings: pruneCopies(options.backupDir, copy) } };
}
