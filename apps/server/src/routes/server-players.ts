import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../app/role-guards';

import { resolveServerByIdOrSendError } from './servers';

export const registerServerPlayersRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/players - Connected players over RCON (DSM-00194)
  fastify.get<{ Params: { id: string } }>(
    '/:id/players',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      return reply.send(await fastify.playerList.get(server));
    },
  );
};
