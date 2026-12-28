import type { FastifyPluginAsync } from 'fastify';

import { listSessions, revokeOwnedSession, revokeSessions } from '../services/identity/sessions';
import { sendApiError } from '../utils/api-error';

export const registerSessionsRoutes: FastifyPluginAsync = async fastify => {
  fastify.get(
    '/',
    {
      onRequest: [fastify.authenticate],
    },
    async (request, reply) => {
      const list = listSessions(fastify.db, request.user.sub, request.user.sid);

      return reply.send({
        sessions: list,
        totalCount: list.length,
      });
    },
  );

  fastify.delete(
    '/:id',
    {
      onRequest: [fastify.authenticate],
      config: { audit: 'sessionEnd' },
    },
    async (request, reply) => {
      const sessionId = (request.params as { id: string }).id;

      // GUARD-02: Anti-IDOR, only a session owned by the user is revoked
      const revoked = revokeOwnedSession(
        { db: fastify.db, hub: fastify.sseHub },
        request.user.sub,
        sessionId,
      );
      if (!revoked) {
        return sendApiError(reply, 404, 'AUTH_SESSION_NOT_FOUND', 'Session not found');
      }

      return reply.send({
        success: true,
        message: 'Session revoked successfully',
      });
    },
  );

  fastify.post(
    '/revoke-others',
    {
      onRequest: [fastify.authenticate],
      config: { audit: 'sessionsEndOthers' },
    },
    async (request, reply) => {
      const revoked = revokeSessions(
        { db: fastify.db, hub: fastify.sseHub },
        { userId: request.user.sub, exceptSid: request.user.sid },
      );
      const count = revoked.length;
      request.auditNote = { details: { count } };

      return reply.send({
        revokedCount: count,
        message: `Successfully revoked ${count} other session${count === 1 ? '' : 's'}`,
      });
    },
  );
};
