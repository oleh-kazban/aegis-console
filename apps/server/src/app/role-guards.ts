import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';

import type { UserRole } from '@aegis/api-contracts';
import { type DsmDatabase, users } from '@aegis/database';

import { sendApiError } from '../utils/api-error';

export const ADMIN_FORBIDDEN_MESSAGE =
  'Administrator privileges are required to perform this action.';
export const ROOT_FORBIDDEN_MESSAGE = 'Root privileges are required to perform this action.';

/** Routes a non-admin role may call after `authenticate`, as "METHOD pattern". */
export const ROLE_GATE_OPEN_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/v1/auth/me',
  'POST /api/v1/setup/root',
  'POST /api/v1/auth/logout',
]);

/** Routes an account with a temporary password may call, as "METHOD pattern". */
export const TEMPORARY_PASSWORD_OPEN_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/v1/auth/me',
  'POST /api/v1/auth/logout',
  'POST /api/v1/profile/change-password',
  'POST /api/v1/auth/profile/change-password',
]);

/** Restrictions come from the stored account, never from the token. */
export async function enforceAccountState(
  db: DsmDatabase,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  const state = db
    .select({ disabled: users.disabled, mustChangePassword: users.mustChangePassword })
    .from(users)
    .where(eq(users.id, request.user.sub))
    .get();
  if (state?.disabled) {
    return sendApiError(reply, 401, 'AUTH_SESSION_INVALID', 'Session is invalid or expired');
  }
  const key = `${request.method} ${request.routeOptions.url}`;
  if (state?.mustChangePassword && !TEMPORARY_PASSWORD_OPEN_ROUTES.has(key)) {
    return sendApiError(
      reply,
      403,
      'AUTH_PASSWORD_CHANGE_REQUIRED',
      'Set your own password to continue.',
    );
  }
  return undefined;
}

export function isAdminRole(role: UserRole | undefined): boolean {
  return role === 'root' || role === 'admin';
}

const forbidAdmin = (reply: FastifyReply) =>
  sendApiError(reply, 403, 'AUTH_FORBIDDEN_ADMIN_REQUIRED', ADMIN_FORBIDDEN_MESSAGE);

export async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  if (!isAdminRole(request.user?.role)) {
    return forbidAdmin(reply);
  }
  return undefined;
}

export async function requireRoot(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  if (request.user?.role !== 'root') {
    return sendApiError(reply, 403, 'AUTH_FORBIDDEN_ROOT_REQUIRED', ROOT_FORBIDDEN_MESSAGE);
  }
  return undefined;
}

/** Default-deny: only admin and root pass, unless the route is in the allowlist. */
export async function enforceRoleGate(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  const key = `${request.method} ${request.routeOptions.url}`;
  if (isAdminRole(request.user?.role) || ROLE_GATE_OPEN_ROUTES.has(key)) {
    return undefined;
  }
  return forbidAdmin(reply);
}
