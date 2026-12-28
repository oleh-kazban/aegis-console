import { and, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';

import {
  type DsmDatabase,
  hashPassword,
  needsRehash,
  users,
  verifyPasswordEqualWork,
} from '@aegis/database';

import type { LoginAttemptGuard } from './attempt-guard';
import { findLoginAccount } from './login-name';

export type LoginCheck =
  | { kind: 'ok'; user: typeof users.$inferSelect; rehash: 'none' | 'done' | 'failed' }
  | {
      kind: 'invalid';
      reason: 'wrong_password' | 'unknown_user' | 'disabled';
      /** The matched account's stored username; never the typed value. */
      account: string | null;
    }
  | { kind: 'delayed'; retryAfterSeconds: number; account: string | null };

export interface LoginCheckDeps {
  db: DsmDatabase;
  guard: LoginAttemptGuard;
  verify?: (password: string, storedHash: string | undefined) => boolean;
  rehash?: (password: string, storedHash: string) => string | null;
}

function upgradeHash(
  db: DsmDatabase,
  user: typeof users.$inferSelect,
  password: string,
  rehash: (password: string, storedHash: string) => string | null,
): 'none' | 'done' | 'failed' {
  if (!needsRehash(user.passwordHash)) return 'none';
  try {
    const fresh = rehash(password, user.passwordHash);
    if (fresh === null) return 'none';
    // Conditional on the old hash: a password change made meanwhile wins.
    const { changes } = db
      .update(users)
      .set({ passwordHash: fresh })
      .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
      .run();
    return changes > 0 ? 'done' : 'none';
  } catch {
    // The failure is reported to the caller as 'failed'; the error text is not kept.
    return 'failed';
  }
}

/**
 * Synchronous on purpose: no await between the guard check and the failure record, so parallel
 * requests cannot all pass the check. Every attempt that is not delayed runs one password check.
 */
export function checkLogin(
  { db, guard, verify = verifyPasswordEqualWork, rehash = hashPassword }: LoginCheckDeps,
  input: { usernameOrEmail: string; password: string },
): LoginCheck {
  const { user, loginKey } = findLoginAccount(db, input.usernameOrEmail);
  // The hash bounds the key size: a login string can be as long as the request body.
  const key = user ? `u:${user.id}` : `l:${createHash('sha256').update(loginKey).digest('hex')}`;

  const state = guard.check(key);
  const account = user?.username ?? null;
  if (!state.allowed) {
    return { kind: 'delayed', retryAfterSeconds: state.retryAfterSeconds, account };
  }

  // `verify` stays first: a disabled account costs the same work and counts towards the delay.
  if (!verify(input.password, user?.passwordHash) || !user || user.disabled) {
    guard.recordFailure(key);
    if (!user) return { kind: 'invalid', reason: 'unknown_user', account };
    return { kind: 'invalid', reason: user.disabled ? 'disabled' : 'wrong_password', account };
  }
  guard.recordSuccess(key);
  return { kind: 'ok', user, rehash: upgradeHash(db, user, input.password, rehash) };
}
