import { randomBytes, randomUUID, scryptSync } from 'node:crypto';

import type { UserRole } from '@aegis/api-contracts';
import { type DsmDatabase, hashPassword, users } from '@aegis/database';

export const DEFAULT_TEST_PASSWORD = 'Test-Pass-123!';

export interface InsertUserOptions {
  id?: string;
  username?: string;
  password?: string;
  role?: UserRole;
  email?: string | null;
  createdAt?: Date;
  /** Stored hash to use instead of a fresh one for `password` (a legacy-format row). */
  passwordHash?: string;
  mustChangePassword?: boolean;
  disabled?: boolean;
}

/** The pre-versioned hash format `salt:key`. Test-only. */
export function legacyPasswordHash(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export interface InsertedUser {
  id: string;
  username: string;
  email: string | null;
  role: UserRole;
  password: string;
  /** Body for POST /api/v1/auth/login. */
  credentials: { usernameOrEmail: string; password: string };
}

/** Drops the unique email index so a spec can hold legacy duplicate emails. Test-only. */
export function dropEmailIndex(target: { sqlite: { exec(sql: string): unknown } }): void {
  target.sqlite.exec('DROP INDEX IF EXISTS idx_users_email_normalized');
}

/** Inserts a user row (default role admin) and returns what a login needs. Test-only. */
export function insertUser(
  target: { db: DsmDatabase },
  options: InsertUserOptions = {},
): InsertedUser {
  const role = options.role ?? 'admin';
  const id = options.id ?? randomUUID();
  const username = options.username ?? `${role}-${id.slice(0, 8)}`;
  const password = options.password ?? DEFAULT_TEST_PASSWORD;
  const email = options.email ?? null;
  target.db
    .insert(users)
    .values({
      id,
      username,
      email,
      passwordHash: options.passwordHash ?? hashPassword(password),
      role,
      mustChangePassword: options.mustChangePassword ?? false,
      disabled: options.disabled ?? false,
      createdAt: options.createdAt ?? new Date(),
    })
    .run();
  return {
    id,
    username,
    email,
    role,
    password,
    credentials: { usernameOrEmail: username, password },
  };
}
