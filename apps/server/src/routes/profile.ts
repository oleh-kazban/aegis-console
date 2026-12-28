import { and, eq, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { changePasswordSchema, localeSchema, updateProfileSchema } from '@aegis/api-contracts';
import { hashPassword, users, verifyPassword } from '@aegis/database';

import { normalizeEmail } from '../services/identity/login-name';
import { revokeSessions } from '../services/identity/sessions';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

const normalizedOrNull = (value: string | null | undefined) =>
  value ? normalizeEmail(value) || null : null;

// A stored language this build does not know (a downgrade or a manual edit) reads as none.
const knownLocale = (value: string | null) => localeSchema.safeParse(value).data ?? null;

/** The email to store, or undefined when none was sent or it equals the stored one after normalization. */
function changedEmail(
  sent: string | null | undefined,
  stored: string | null,
): string | null | undefined {
  if (sent === undefined) {
    return undefined;
  }
  const next = normalizedOrNull(sent);
  return next === normalizedOrNull(stored) ? undefined : next;
}

/** Writes the update in one transaction; false (nothing written) when another account holds the email. */
function saveProfile(
  fastify: FastifyInstance,
  userId: string,
  updates: Partial<typeof users.$inferInsert>,
): boolean {
  return fastify.sqlite
    .transaction(() => {
      const taken =
        updates.email &&
        fastify.db
          .select({ id: users.id })
          .from(users)
          .where(and(sql`lower(trim(${users.email})) = ${updates.email}`, ne(users.id, userId)))
          .get();
      if (taken) {
        return false;
      }
      fastify.db.update(users).set(updates).where(eq(users.id, userId)).run();
      return true;
    })
    .immediate();
}

export const registerProfileRoutes: FastifyPluginAsync = async fastify => {
  fastify.get(
    '/',
    {
      onRequest: [fastify.authenticate],
    },
    async (request, reply) => {
      const user = fastify.db.select().from(users).where(eq(users.id, request.user.sub)).get();
      if (!user) {
        return sendApiError(reply, 401, 'AUTH_USER_NOT_FOUND', 'User not found');
      }

      return reply.send({
        id: user.id,
        username: user.username,
        displayName: user.displayName ?? null,
        email: user.email ?? null,
        role: user.role,
        timezone: user.timezone ?? 'UTC',
        timeFormat: user.timeFormat ?? '24h',
        locale: knownLocale(user.locale),
        createdAt: user.createdAt.toISOString(),
        lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      });
    },
  );

  fastify.patch(
    '/',
    {
      onRequest: [fastify.authenticate],
      config: { audit: 'profileEdit' },
    },
    async (request, reply) => {
      const parsed = parseOrSend(reply, updateProfileSchema, request.body, {
        message: 'Invalid profile update payload',
      });
      if (!parsed) return;

      const { displayName, email, timezone, timeFormat, locale } = parsed;

      // Validate timezone as IANA identifier if provided
      if (timezone !== undefined) {
        try {
          Intl.DateTimeFormat(undefined, { timeZone: timezone });
        } catch {
          const message = 'Invalid IANA timezone identifier';
          return sendApiError(reply, 400, 'VALIDATION_FAILED', {
            message,
            fieldErrors: { timezone: { code: 'INVALID_VALUE', message } },
          });
        }
      }

      // Check user exists
      const user = fastify.db.select().from(users).where(eq(users.id, request.user.sub)).get();
      if (!user) {
        return sendApiError(reply, 401, 'AUTH_USER_NOT_FOUND', 'User not found');
      }

      // GUARD-03: whitelisted mutations only (username and role are strictly immutable)
      const updates: Partial<typeof users.$inferInsert> = {};
      if (displayName !== undefined) {
        updates.displayName = displayName;
      }
      // An email that is the same after normalization is neither rewritten nor rechecked.
      const newEmail = changedEmail(email, user.email);
      if (newEmail !== undefined) {
        updates.email = newEmail;
      }
      if (timezone !== undefined) {
        updates.timezone = timezone;
      }
      if (timeFormat !== undefined) {
        updates.timeFormat = timeFormat;
      }
      if (locale !== undefined) {
        updates.locale = locale;
      }

      if (Object.keys(updates).length > 0 && !saveProfile(fastify, user.id, updates)) {
        const message = 'This email is already used by another account';
        return sendApiError(reply, 409, 'AUTH_EMAIL_TAKEN', {
          message,
          fieldErrors: { email: { code: 'AUTH_EMAIL_TAKEN', message } },
        });
      }

      const updated = fastify.db.select().from(users).where(eq(users.id, user.id)).get();
      if (!updated) {
        return sendApiError(reply, 401, 'AUTH_USER_NOT_FOUND', 'User not found');
      }

      return reply.send({
        id: updated.id,
        username: updated.username,
        displayName: updated.displayName ?? null,
        email: updated.email ?? null,
        role: updated.role,
        timezone: updated.timezone ?? 'UTC',
        timeFormat: updated.timeFormat ?? '24h',
        locale: knownLocale(updated.locale),
        createdAt: updated.createdAt.toISOString(),
        lastLoginAt: updated.lastLoginAt ? updated.lastLoginAt.toISOString() : null,
      });
    },
  );

  fastify.post(
    '/change-password',
    {
      onRequest: [fastify.authenticate, fastify.changePasswordLimit],
      config: { audit: 'passwordChange' },
    },
    async (request, reply) => {
      const parsed = parseOrSend(reply, changePasswordSchema, request.body, {
        message: error => error.issues[0]?.message || 'Invalid password change payload',
      });
      if (!parsed) return;

      const { currentPassword, newPassword } = parsed;

      const user = fastify.db.select().from(users).where(eq(users.id, request.user.sub)).get();
      if (!user) {
        return sendApiError(reply, 401, 'AUTH_USER_NOT_FOUND', 'User not found');
      }

      // GUARD-01: verify currentPassword before any mutation
      if (!verifyPassword(currentPassword, user.passwordHash)) {
        const message = 'Current password does not match';
        return sendApiError(reply, 400, 'AUTH_PASSWORD_MISMATCH', {
          message,
          fieldErrors: { currentPassword: { code: 'AUTH_PASSWORD_MISMATCH', message } },
        });
      }

      if (user.mustChangePassword && newPassword === currentPassword) {
        const message = 'The new password must differ from the temporary one';
        return sendApiError(reply, 400, 'AUTH_PASSWORD_UNCHANGED', {
          message,
          fieldErrors: { newPassword: { code: 'AUTH_PASSWORD_UNCHANGED', message } },
        });
      }

      // Update password hash
      const newPasswordHash = hashPassword(newPassword);
      // Conditional on the verified hash: a reset from the host, in another process, wins.
      const { changes } = fastify.db
        .update(users)
        .set({ passwordHash: newPasswordHash, mustChangePassword: false })
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .run();
      if (changes === 0) {
        return sendApiError(reply, 401, 'AUTH_SESSION_INVALID', 'Session is invalid or expired');
      }

      // Auto-revoke all other sessions for this user (R-01)
      revokeSessions(
        { db: fastify.db, hub: fastify.sseHub },
        { userId: user.id, exceptSid: request.user.sid },
      );

      return reply.send({
        success: true,
        message: 'Password updated successfully',
      });
    },
  );
};
