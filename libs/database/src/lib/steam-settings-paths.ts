import type Database from 'better-sqlite3';
import fs from 'node:fs';

export interface SteamSettingsPathsDeps {
  /** True when no migration was applied before this run: the 0004 row was just seeded. */
  fresh?: boolean;
  platform?: NodeJS.Platform;
  exists?: (target: string) => boolean;
}

type PathColumn = 'steam_cmd_path' | 'steam_workshop_path' | 'steam_meta_path';

/** The exact values migration 0004 seeded; column names are constants, never input. */
const WIN32_GUESSES: Record<PathColumn, string> = {
  steam_cmd_path: 'C:\\steamcmd\\steamcmd.exe',
  steam_workshop_path: 'C:\\DayZServer\\steamapps\\workshop',
  steam_meta_path: 'C:\\DayZServer\\steamapps',
};

const POSIX_GUESSES: Record<PathColumn, string> = {
  steam_cmd_path: '/usr/games/steamcmd',
  steam_workshop_path: '/var/dayz/workshop',
  steam_meta_path: '/var/dayz/steamapps',
};

const COLUMNS =
  'id, steam_cmd_path, steam_workshop_path, steam_meta_path, auth_mode, steam_username, ' +
  'steam_password_encrypted, game_server_app_id, workshop_app_id, branch, ' +
  'branch_password_encrypted, session_status, created_at, updated_at, steam_web_api_key_encrypted';

/** SQLite cannot drop NOT NULL in place, so the table is rebuilt; values are copied by SQL. */
function rebuildWithNullablePaths(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE steam_settings_new (
      id TEXT PRIMARY KEY,
      steam_cmd_path TEXT,
      steam_workshop_path TEXT,
      steam_meta_path TEXT,
      auth_mode TEXT NOT NULL DEFAULT 'anonymous',
      steam_username TEXT,
      steam_password_encrypted TEXT,
      game_server_app_id INTEGER NOT NULL DEFAULT 223350,
      workshop_app_id INTEGER NOT NULL DEFAULT 221100,
      branch TEXT NOT NULL DEFAULT 'public',
      branch_password_encrypted TEXT,
      session_status TEXT NOT NULL DEFAULT 'UNAUTHENTICATED',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      steam_web_api_key_encrypted TEXT
    );
    INSERT INTO steam_settings_new (${COLUMNS}) SELECT ${COLUMNS} FROM steam_settings;
    DROP TABLE steam_settings;
    ALTER TABLE steam_settings_new RENAME TO steam_settings;
  `);
}

/**
 * Makes the three Steam paths nullable and clears the platform guesses 0004 stored.
 * On an existing database a guess is cleared only when it does not exist on disk.
 * Idempotent: a second run skips the rebuild and matches nothing new.
 */
export function migrateSteamSettingsNullablePaths(
  sqlite: Database.Database,
  deps: SteamSettingsPathsDeps = {},
): void {
  const { fresh = false, platform = process.platform, exists = fs.existsSync } = deps;

  const columns = sqlite.pragma('table_info(steam_settings)') as {
    name: string;
    notnull: number;
  }[];
  if (columns.find(c => c.name === 'steam_cmd_path')?.notnull === 1) {
    rebuildWithNullablePaths(sqlite);
  }

  const guesses = platform === 'win32' ? WIN32_GUESSES : POSIX_GUESSES;
  for (const [column, guess] of Object.entries(guesses) as [PathColumn, string][]) {
    if (fresh || !exists(guess)) {
      sqlite
        .prepare(
          `UPDATE steam_settings SET ${column} = NULL WHERE id = 'default' AND ${column} = ?`,
        )
        .run(guess);
    }
  }
}
