import { createHash } from 'node:crypto';

import { type DsmDatabase, users, verifyPasswordEqualWork } from '@aegis/database';

import type { LoginAttemptGuard } from './attempt-guard';
import { findLoginAccount } from './login-name';

export type LoginCheck =
  | { kind: 'ok'; user: typeof users.$inferSelect }
  | { kind: 'invalid' }
  | { kind: 'delayed'; retryAfterSeconds: number };

export interface LoginCheckDeps {
  db: DsmDatabase;
  guard: LoginAttemptGuard;
  verify?: (password: string, storedHash: string | undefined) => boolean;
}

/**
 * Synchronous on purpose: no await between the guard check and the failure record, so parallel
 * requests cannot all pass the check. Every attempt that is not delayed runs one password check.
 */
export function checkLogin(
  { db, guard, verify = verifyPasswordEqualWork }: LoginCheckDeps,
  input: { usernameOrEmail: string; password: string },
): LoginCheck {
  const { user, loginKey } = findLoginAccount(db, input.usernameOrEmail);
  // The hash bounds the key size: a login string can be as long as the request body.
  const key = user ? `u:${user.id}` : `l:${createHash('sha256').update(loginKey).digest('hex')}`;

  const state = guard.check(key);
  if (!state.allowed) return { kind: 'delayed', retryAfterSeconds: state.retryAfterSeconds };

  if (!verify(input.password, user?.passwordHash) || !user) {
    guard.recordFailure(key);
    return { kind: 'invalid' };
  }
  guard.recordSuccess(key);
  return { kind: 'ok', user };
}
