import { eq, sql } from 'drizzle-orm';

import { type DsmDatabase, users } from '@aegis/database';

type User = typeof users.$inferSelect;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Input with `@` is an email (ignoring case and surrounding spaces); anything else is a username,
 * exactly as typed. An email held by two accounts matches none. `loginKey` names the login for
 * the counter of an unknown account.
 */
export function findLoginAccount(
  db: DsmDatabase,
  input: string,
): { user: User | undefined; loginKey: string } {
  if (input.includes('@')) {
    const loginKey = normalizeEmail(input);
    const rows = db
      .select()
      .from(users)
      .where(sql`lower(trim(${users.email})) = ${loginKey}`)
      .limit(2)
      .all();
    return { user: rows.length === 1 ? rows[0] : undefined, loginKey };
  }
  return { user: db.select().from(users).where(eq(users.username, input)).get(), loginKey: input };
}
