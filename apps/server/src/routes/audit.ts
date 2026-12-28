import type { FastifyPluginAsync } from 'fastify';

import { auditQuerySchema } from '@aegis/api-contracts';

import { requireRoot } from '../app/role-guards';
import { parseOrSend } from '../utils/request-parse';

// Read-only on purpose: no route creates, edits or deletes a record.
export const registerAuditRoutes: FastifyPluginAsync = async fastify => {
  const onRequest = [fastify.authenticate, requireRoot];

  fastify.get('/', { onRequest }, async (request, reply) => {
    const query = parseOrSend(reply, auditQuerySchema, request.query);
    if (!query) return;
    return reply.send(fastify.auditLog.list(query));
  });

  fastify.get('/filters', { onRequest }, async (_request, reply) =>
    reply.send(fastify.auditLog.filters()),
  );
};
