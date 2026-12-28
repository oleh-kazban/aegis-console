import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

import { type MigrationResult, runMigrations, type SchemaState, schemaState } from './migrations';
import * as schema from './schema';

export interface DatabaseOptions {
  dbPath: string;
  vaultKeyDir?: string;
  /** Folder for the copy taken before an upgrade. */
  backupDir?: string;
}

export type DsmDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseInstance {
  db: DsmDatabase;
  sqlite: Database.Database;
  close: () => void;
  /** Set when this start copied the database before upgrading it. */
  backup?: MigrationResult['backup'];
}

export function initDatabase(options: DatabaseOptions): DatabaseInstance {
  const { dbPath } = options;

  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const sqlite = new Database(dbPath, { timeout: 5000 });

  let migrated: MigrationResult;
  try {
    // High-performance and data-integrity pragmas per PERSISTENCE_SPEC.md
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');

    // Run declarative migrations
    migrated = runMigrations(sqlite, {
      vaultKeyDir: options.vaultKeyDir,
      backupDir: options.backupDir,
    });
  } catch (error) {
    sqlite.close();
    throw error;
  }

  const db = drizzle(sqlite, { schema });

  return { db, sqlite, close: () => sqlite.close(), backup: migrated.backup };
}

/** Opens a database that must already exist: no folder, file or migration is created. */
export function openExistingDatabase(dbPath: string): DatabaseInstance & { schema: SchemaState } {
  const sqlite = new Database(dbPath, { fileMustExist: true, timeout: 5000 });
  try {
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('synchronous = NORMAL');
    const state = schemaState(sqlite);
    const db = drizzle(sqlite, { schema });
    return { db, sqlite, close: () => sqlite.close(), schema: state };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
