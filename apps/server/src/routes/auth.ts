import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'node:crypto';

import {
  type AuthUserDto,
  refreshRequestSchema,
  type RefreshResponseDto,
  signInRequestSchema,
  USER_ROLE_VALUES,
} from '@aegis/api-contracts';
import { sessions, users } from '@aegis/database';

import { checkLogin } from '../services/identity/login-attempt';
import { rotateRefreshToken } from '../services/identity/refresh-rotation';
import { revokeSessions } from '../services/identity/sessions';
import { isSetupExpired } from '../services/identity/setup-account';
import { clientAddress, issueSignIn, signInContext } from '../services/identity/sign-in';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

export const registerAuthRoutes: FastifyPluginAsync = async fastify => {
  fastify.post(
    '/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
        audit: 'signIn',
      },
      schema: {
        body: {
          type: 'object',
          properties: {
            usernameOrEmail: { type: 'string' },
            password: { type: 'string' },
            rememberMe: { type: 'boolean' },
          },
        },
        response: {
          200: {
            type: 'object',
            required: ['accessToken', 'refreshToken', 'expiresIn', 'user'],
            properties: {
              accessToken: { type: 'string' },
              refreshToken: { type: 'string' },
              expiresIn: { type: 'number' },
              user: {
                type: 'object',
                required: ['id', 'username', 'role'],
                properties: {
                  id: { type: 'string' },
                  username: { type: 'string' },
                  displayName: { type: 'string' },
                  email: { type: 'string' },
                  role: { type: 'string', enum: [...USER_ROLE_VALUES] },
                  mustChangePassword: { type: 'boolean' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const parsed = parseOrSend(reply, signInRequestSchema, request.body, {
        message: 'Invalid request payload',
      });
      if (!parsed) return;

      const { usernameOrEmail, password } = parsed;
      const result = checkLogin(
        { db: fastify.db, guard: fastify.loginGuard },
        {
          usernameOrEmail,
          password,
        },
      );
      if (result.kind !== 'ok') {
        // The 401 body stays identical for both reasons; only the log tells them apart.
        const reason = result.kind === 'invalid' ? result.reason : 'too_many_attempts';
        request.log.warn(
          {
            event: 'sign_in_failed',
            usernameOrEmail: usernameOrEmail.slice(0, 100),
            ip: clientAddress(request.ip),
            reason,
          },
          'Sign-in failed',
        );
        fastify.auditLog.recordFailedSignIn({
          username: result.account,
          clientAddress: clientAddress(request.ip),
          reason,
        });
      }
      if (result.kind === 'delayed') {
        const seconds = result.retryAfterSeconds;
        reply.header('retry-after', String(seconds));
        return sendApiError(reply, 429, 'AUTH_TOO_MANY_ATTEMPTS', {
          message: 'Too many failed sign-in attempts',
          params: { retryAfterSeconds: seconds },
        });
      }
      if (result.kind === 'invalid') {
        return sendApiError(reply, 401, 'AUTH_INVALID_CREDENTIALS', 'Invalid username or password');
      }
      if (result.rehash === 'failed') {
        request.log.warn({ userId: result.user.id }, 'Password hash upgrade failed');
      }
      const { user } = result;

      const ctx = signInContext(request, Boolean(parsed.rememberMe));
      if (user.role === 'setup' && isSetupExpired(user.createdAt, ctx.now)) {
        return sendApiError(
          reply,
          401,
          'AUTH_SETUP_SESSION_EXPIRED',
          'The setup session has expired',
        );
      }

      const response = issueSignIn(
        {
          db: fastify.db,
          signToken: (payload, expiresIn) => fastify.jwt.sign(payload, { expiresIn }),
        },
        user,
        ctx,
      );

      request.auditNote = { actor: user.username, clientAddress: ctx.ipAddress };
      return reply.send(response);
    },
  );

  fastify.post(
    '/refresh',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
        audit: false,
      },
      schema: {
        body: {
          type: 'object',
          properties: {
            refreshToken: { type: 'string' },
          },
        },
        response: {
          200: {
            type: 'object',
            required: ['accessToken', 'refreshToken', 'expiresIn'],
            properties: {
              accessToken: { type: 'string' },
              refreshToken: { type: 'string' },
              expiresIn: { type: 'number' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const parsed = parseOrSend(reply, refreshRequestSchema, request.body, {
        message: 'Invalid request payload',
      });
      if (!parsed) return;

      const { refreshToken } = parsed;

      try {
        const payload = fastify.jwt.verify<{
          sub: string;
          type?: string;
          sid?: string;
          jti?: string;
        }>(refreshToken);
        if (payload.type !== 'refresh') {
          return sendApiError(reply, 401, 'AUTH_TOKEN_TYPE_INVALID', 'Invalid token type');
        }
        const { sid, jti } = payload;
        if (!sid || !jti) {
          throw new Error('Refresh token without sid or jti');
        }

        const user = fastify.db.select().from(users).where(eq(users.id, payload.sub)).get();
        if (!user) {
          return sendApiError(reply, 401, 'AUTH_USER_NOT_FOUND', 'User not found');
        }
        if (user.disabled) {
          return sendApiError(
            reply,
            401,
            'AUTH_SESSION_EXPIRED',
            'Session has expired or was revoked',
          );
        }

        const now = new Date();
        const result = rotateRefreshToken(fastify.sqlite, fastify.db, {
          sid,
          jti,
          now,
          newJti: randomUUID(),
        });
        if (result.kind !== 'rotated') {
          if (result.kind === 'reuse') {
            request.log.warn({ sid, userId: user.id }, 'Refresh token reuse, session ended');
            fastify.sseHub.closeSession(sid);
          }
          return sendApiError(
            reply,
            401,
            'AUTH_SESSION_EXPIRED',
            'Session has expired or was revoked',
          );
        }

        const accessToken = fastify.jwt.sign(
          {
            sub: user.id,
            username: user.username,
            role: user.role,
            type: 'access',
            sid,
          },
          { expiresIn: '15m' },
        );
        const newRefreshToken = fastify.jwt.sign(
          { sub: user.id, type: 'refresh', sid, jti: result.jti },
          {
            expiresIn: Math.max(
              1,
              Math.floor((result.session.expiresAt.getTime() - now.getTime()) / 1000),
            ),
          },
        );

        const response: RefreshResponseDto = {
          accessToken,
          refreshToken: newRefreshToken,
          expiresIn: 900,
        };
        return reply.send(response);
      } catch {
        return sendApiError(
          reply,
          401,
          'AUTH_REFRESH_TOKEN_INVALID',
          'Invalid or expired refresh token',
        );
      }
    },
  );

  fastify.post(
    '/logout',
    { onRequest: [fastify.authenticateIgnoringSession], config: { audit: false } },
    async (request, reply) => {
      const { sid, sub } = request.user;
      // Only the owner's row: a token's sid must not end another user's session
      const owned = fastify.db
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, sid), eq(sessions.userId, sub)))
        .get();
      if (owned) revokeSessions({ db: fastify.db, hub: fastify.sseHub }, { sid });
      return reply.code(204).send();
    },
  );

  fastify.get(
    '/me',
    {
      onRequest: [fastify.authenticate],
      schema: {
        response: {
          200: {
            type: 'object',
            required: ['id', 'username', 'role'],
            properties: {
              id: { type: 'string' },
              username: { type: 'string' },
              displayName: { type: 'string' },
              email: { type: 'string' },
              role: { type: 'string', enum: [...USER_ROLE_VALUES] },
              mustChangePassword: { type: 'boolean' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const user = fastify.db.select().from(users).where(eq(users.id, request.user.sub)).get();
      if (!user) {
        return sendApiError(reply, 401, 'AUTH_USER_NOT_FOUND', 'User not found');
      }

      const response: AuthUserDto = {
        id: user.id,
        username: user.username,
        displayName: user.displayName ?? undefined,
        email: user.email ?? undefined,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
      };

      return reply.send(response);
    },
  );
};
