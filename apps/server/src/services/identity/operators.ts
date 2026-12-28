import type Database from 'better-sqlite3';
import { eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import type { OperatorDto, SessionDto } from '@aegis/api-contracts';
import {
  type DsmDatabase,
  hashPassword,
  UNUSABLE_PASSWORD_HASH,
  type User,
  users,
} from '@aegis/database';

import type { SseHub } from '../realtime/sse-hub';

import type { LoginAttemptGuard } from './attempt-guard';
import { findLoginAccount } from './login-name';
import { listSessions, revokeOwnedSession, revokeSessions } from './sessions';
import { generateTemporaryPassword } from './temporary-password';

interface OperatorDeps {
  db: DsmDatabase;
  sqlite: Database.Database;
  hub: Pick<SseHub, 'closeSession'>;
}

export type OperatorRefusal = 'not-found' | 'root';
type Managed = { kind: 'ok'; user: User } | { kind: OperatorRefusal };

// Field by field: the password hash and the email never leave this file.
function toOperator(user: User): OperatorDto {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role === 'root' ? 'root' : 'admin',
    disabled: user.disabled,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

function findManagedAdmin(db: DsmDatabase, id: string): Managed {
  const user = db.select().from(users).where(eq(users.id, id)).get();
  if (user?.role === 'root') return { kind: 'root' };
  return user?.role === 'admin' ? { kind: 'ok', user } : { kind: 'not-found' };
}

export function listOperators(db: DsmDatabase): OperatorDto[] {
  return db
    .select()
    .from(users)
    .where(inArray(users.role, ['root', 'admin']))
    .orderBy(sql`${users.role} <> 'root'`, sql`${users.username} COLLATE NOCASE`)
    .all()
    .map(toOperator);
}

export function createOperator(
  { db, sqlite }: Pick<OperatorDeps, 'db' | 'sqlite'>,
  username: string,
): { kind: 'ok'; operator: OperatorDto; temporaryPassword: string } | { kind: 'username-taken' } {
  const temporaryPassword = generateTemporaryPassword();
  // Outside the transaction, so the write lock is held briefly.
  const passwordHash = hashPassword(temporaryPassword);

  return sqlite
    .transaction(() => {
      const sameName = sql`${users.username} = ${username} COLLATE NOCASE`;
      if (db.select({ id: users.id }).from(users).where(sameName).get()) {
        return { kind: 'username-taken' as const };
      }
      const user = db
        .insert(users)
        .values({
          id: randomUUID(),
          username,
          passwordHash,
          role: 'admin',
          mustChangePassword: true,
          createdAt: new Date(),
        })
        .returning()
        .get();
      return { kind: 'ok' as const, operator: toOperator(user), temporaryPassword };
    })
    .immediate();
}

export function setOperatorDisabled(
  { db, sqlite, hub }: OperatorDeps,
  id: string,
  disabled: boolean,
): { kind: 'ok'; operator: OperatorDto } | { kind: OperatorRefusal } {
  return sqlite
    .transaction(() => {
      const found = findManagedAdmin(db, id);
      if (found.kind !== 'ok') return found;
      db.update(users).set({ disabled }).where(eq(users.id, id)).run();
      if (disabled) revokeSessions({ db, hub }, { userId: id });
      return { kind: 'ok' as const, operator: toOperator({ ...found.user, disabled }) };
    })
    .immediate();
}

export function resetOperatorPassword(
  { db, sqlite, hub, guard }: OperatorDeps & { guard: LoginAttemptGuard },
  id: string,
): { kind: 'ok'; operator: OperatorDto; temporaryPassword: string } | { kind: OperatorRefusal } {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = hashPassword(temporaryPassword);

  const result = sqlite
    .transaction(() => {
      const found = findManagedAdmin(db, id);
      if (found.kind !== 'ok') return found;
      db.update(users)
        .set({ passwordHash, mustChangePassword: true })
        .where(eq(users.id, id))
        .run();
      revokeSessions({ db, hub }, { userId: id });
      const operator = toOperator({ ...found.user, mustChangePassword: true });
      return { kind: 'ok' as const, operator, temporaryPassword };
    })
    .immediate();
  if (result.kind === 'ok') guard.recordSuccess(`u:${id}`);
  return result;
}

/**
 * Recovery from a shell on the host: unlike the web reset it also covers root. A running server
 * ends the event streams of the deleted sessions itself, on its next heartbeat.
 */
export function resetPasswordFromHost(
  { db, sqlite }: Pick<OperatorDeps, 'db' | 'sqlite'>,
  username: string,
):
  | { kind: 'ok'; username: string; disabled: boolean; temporaryPassword: string }
  | { kind: 'not-found'; setupPending: boolean } {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = hashPassword(temporaryPassword);

  return sqlite
    .transaction(() => {
      // An `@` would make `findLoginAccount` match by email.
      const user = username.includes('@') ? undefined : findLoginAccount(db, username).user;
      if (
        !user ||
        (user.role !== 'root' && user.role !== 'admin') ||
        user.passwordHash === UNUSABLE_PASSWORD_HASH
      ) {
        const root = db.select({ id: users.id }).from(users).where(eq(users.role, 'root')).get();
        return { kind: 'not-found' as const, setupPending: user?.role === 'setup' || !root };
      }
      db.update(users)
        .set({ passwordHash, mustChangePassword: true })
        .where(eq(users.id, user.id))
        .run();
      revokeSessions({ db, hub: { closeSession: () => 0 } }, { userId: user.id });
      return {
        kind: 'ok' as const,
        username: user.username,
        disabled: user.disabled,
        temporaryPassword,
      };
    })
    .immediate();
}

export function listOperatorSessions(
  db: DsmDatabase,
  id: string,
): { kind: 'ok'; sessions: SessionDto[] } | { kind: OperatorRefusal } {
  const found = findManagedAdmin(db, id);
  return found.kind === 'ok' ? { kind: 'ok', sessions: listSessions(db, id) } : found;
}

export function revokeOperatorSession(
  { db, hub }: Pick<OperatorDeps, 'db' | 'hub'>,
  id: string,
  sessionId: string,
): { kind: 'ok' | 'session-not-found' | OperatorRefusal } {
  const found = findManagedAdmin(db, id);
  if (found.kind !== 'ok') return found;
  return { kind: revokeOwnedSession({ db, hub }, id, sessionId) ? 'ok' : 'session-not-found' };
}

export function revokeOperatorSessions(
  { db, hub }: Pick<OperatorDeps, 'db' | 'hub'>,
  id: string,
): { kind: 'ok' | OperatorRefusal } {
  const found = findManagedAdmin(db, id);
  if (found.kind !== 'ok') return found;
  revokeSessions({ db, hub }, { userId: id });
  return { kind: 'ok' };
}

export function deleteOperator(
  { db, sqlite, hub }: OperatorDeps,
  id: string,
): { kind: 'ok' | OperatorRefusal } {
  return sqlite
    .transaction(() => {
      const found = findManagedAdmin(db, id);
      if (found.kind !== 'ok') return found;
      // Sessions first: the cascade would remove the rows but leave their streams open.
      revokeSessions({ db, hub }, { userId: id });
      db.delete(users).where(eq(users.id, id)).run();
      return { kind: 'ok' as const };
    })
    .immediate();
}
