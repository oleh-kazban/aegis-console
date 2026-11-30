import type Database from 'better-sqlite3';

export const USER_EMAIL_INDEX = 'idx_users_email_normalized';

/**
 * Creates the unique index on the normalized email, but only when no two accounts share one.
 * Never throws on duplicates and never changes a row; it returns the usernames per shared
 * email (no emails), so the caller can report them. Safe to call at every start.
 */
export function ensureUserEmailIndex(sqlite: Database.Database): { conflicts: string[][] } {
  const rows = sqlite
    .prepare(
      `SELECT group_concat(username, char(31)) AS names FROM users
       WHERE email IS NOT NULL GROUP BY lower(trim(email)) HAVING count(*) > 1`,
    )
    .all() as { names: string }[];
  if (rows.length > 0) {
    return {
      conflicts: rows.map(row => row.names.split('\u001f').sort((a, b) => a.localeCompare(b))),
    };
  }
  sqlite.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS ${USER_EMAIL_INDEX} ON users (lower(trim(email))) WHERE email IS NOT NULL`,
  );
  return { conflicts: [] };
}
