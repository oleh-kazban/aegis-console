import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';

import {
  createOperatorRequestSchema,
  operatorIdParamSchema,
  operatorSessionParamSchema,
  updateOperatorRequestSchema,
} from '@aegis/api-contracts';
import { users } from '@aegis/database';

import { requireRoot } from '../app/role-guards';
import {
  createOperator,
  deleteOperator,
  listOperators,
  listOperatorSessions,
  type OperatorRefusal,
  resetOperatorPassword,
  revokeOperatorSession,
  revokeOperatorSessions,
  setOperatorDisabled,
} from '../services/identity/operators';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

function sendRefusal(reply: FastifyReply, kind: OperatorRefusal) {
  return kind === 'root'
    ? sendApiError(reply, 409, 'OPERATOR_ROOT_PROTECTED', 'The root account cannot be managed')
    : sendApiError(reply, 404, 'OPERATOR_NOT_FOUND', 'Account not found');
}

// Never log request or response bodies here: responses carry temporary passwords.
export const registerOperatorsRoutes: FastifyPluginAsync = async fastify => {
  const onRequest = [fastify.authenticate, requireRoot];
  const deps = () => ({ db: fastify.db, sqlite: fastify.sqlite, hub: fastify.sseHub });

  // Read before the service call, which may delete the account.
  const noteTarget = (request: FastifyRequest, id: string) => {
    const account = fastify.db.select().from(users).where(eq(users.id, id)).get();
    request.auditNote = { ...request.auditNote, target: account?.username };
  };

  fastify.get('/', { onRequest }, async (_request, reply) =>
    reply.send({ operators: listOperators(fastify.db) }),
  );

  fastify.post('/', { onRequest, config: { audit: 'operatorCreate' } }, async (request, reply) => {
    const body = parseOrSend(reply, createOperatorRequestSchema, request.body, {
      message: 'Invalid request payload',
    });
    if (!body) return;

    const result = createOperator(deps(), body.username);
    if (result.kind === 'username-taken') {
      const message = 'This username is already taken';
      return sendApiError(reply, 409, 'AUTH_USERNAME_TAKEN', {
        message,
        fieldErrors: { username: { code: 'AUTH_USERNAME_TAKEN', message } },
      });
    }
    const { operator, temporaryPassword } = result;
    request.auditNote = { target: operator.username };
    return reply.send({ operator, temporaryPassword });
  });

  fastify.patch(
    '/:id',
    { onRequest, config: { audit: 'operatorDisable' } },
    async (request, reply) => {
      const params = parseOrSend(reply, operatorIdParamSchema, request.params, {
        message: 'Invalid account id',
      });
      if (!params) return;
      const body = parseOrSend(reply, updateOperatorRequestSchema, request.body, {
        message: 'Invalid request payload',
      });
      if (!body) return;

      if (!body.disabled) request.auditNote = { action: 'operatorEnable' };
      noteTarget(request, params.id);
      const result = setOperatorDisabled(deps(), params.id, body.disabled);
      if (result.kind !== 'ok') return sendRefusal(reply, result.kind);
      return reply.send({ operator: result.operator });
    },
  );

  fastify.post(
    '/:id/reset-password',
    { onRequest, config: { audit: 'operatorResetPassword' } },
    async (request, reply) => {
      const params = parseOrSend(reply, operatorIdParamSchema, request.params, {
        message: 'Invalid account id',
      });
      if (!params) return;

      noteTarget(request, params.id);
      const result = resetOperatorPassword({ ...deps(), guard: fastify.loginGuard }, params.id);
      if (result.kind !== 'ok') return sendRefusal(reply, result.kind);
      const { operator, temporaryPassword } = result;
      return reply.send({ operator, temporaryPassword });
    },
  );

  fastify.get('/:id/sessions', { onRequest }, async (request, reply) => {
    const params = parseOrSend(reply, operatorIdParamSchema, request.params, {
      message: 'Invalid account id',
    });
    if (!params) return;

    const result = listOperatorSessions(fastify.db, params.id);
    if (result.kind !== 'ok') return sendRefusal(reply, result.kind);
    return reply.send({ sessions: result.sessions, totalCount: result.sessions.length });
  });

  fastify.delete(
    '/:id/sessions/:sessionId',
    { onRequest, config: { audit: 'operatorSessionDelete' } },
    async (request, reply) => {
      const params = parseOrSend(reply, operatorSessionParamSchema, request.params, {
        message: 'Invalid account or session id',
      });
      if (!params) return;

      noteTarget(request, params.id);
      const result = revokeOperatorSession(deps(), params.id, params.sessionId);
      if (result.kind === 'session-not-found') {
        return sendApiError(reply, 404, 'AUTH_SESSION_NOT_FOUND', 'Session not found');
      }
      if (result.kind !== 'ok') return sendRefusal(reply, result.kind);
      return reply.code(204).send();
    },
  );

  fastify.post(
    '/:id/revoke-sessions',
    { onRequest, config: { audit: 'operatorRevokeSessions' } },
    async (request, reply) => {
      const params = parseOrSend(reply, operatorIdParamSchema, request.params, {
        message: 'Invalid account id',
      });
      if (!params) return;

      noteTarget(request, params.id);
      const result = revokeOperatorSessions(deps(), params.id);
      if (result.kind !== 'ok') return sendRefusal(reply, result.kind);
      return reply.code(204).send();
    },
  );

  fastify.delete(
    '/:id',
    { onRequest, config: { audit: 'operatorDelete' } },
    async (request, reply) => {
      const params = parseOrSend(reply, operatorIdParamSchema, request.params, {
        message: 'Invalid account id',
      });
      if (!params) return;

      noteTarget(request, params.id);
      const result = deleteOperator(deps(), params.id);
      if (result.kind !== 'ok') return sendRefusal(reply, result.kind);
      return reply.code(204).send();
    },
  );
};
