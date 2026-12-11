import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../app/role-guards';

import { resolveServerByIdOrSendError } from './servers';

export const registerServerTelemetryRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/telemetry - Latest CPU and memory samples of a running server (DSM-00177)
  fastify.get<{ Params: { id: string } }>(
    '/:id/telemetry',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      return reply.send(fastify.telemetry.get(server.id));
    },
  );
};
