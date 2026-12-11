import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../app/role-guards';

import { resolveServerByIdOrSendError } from './servers';

export const registerServerQueryRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/query - Live A2S info of a running server, cached briefly (DSM-00190)
  fastify.get<{ Params: { id: string } }>(
    '/:id/query',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      return reply.send(await fastify.serverQuery.get(server));
    },
  );
};
