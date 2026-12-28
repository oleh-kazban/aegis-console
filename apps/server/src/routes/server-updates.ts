import type { FastifyPluginAsync } from 'fastify';

import {
  type ServerUpdateStatusQueryDto,
  serverUpdateStatusQuerySchema,
  triggerServerUpdateSchema,
} from '@aegis/api-contracts';

import { requireAdmin } from '../app/role-guards';
import { sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

export const registerServerUpdateRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/update-status (DSM-00377)
  fastify.get<{ Params: { id: string }; Querystring: ServerUpdateStatusQueryDto }>(
    '/:id/update-status',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const query = parseOrSend(reply, serverUpdateStatusQuerySchema, request.query);
      if (!query) return;

      try {
        return reply.send(
          await fastify.serverUpdate.getUpdateStatus(server, { refresh: query.refresh }),
        );
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/update (DSM-00378)
  fastify.post<{ Params: { id: string } }>(
    '/:id/update',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverUpdate' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const body = parseOrSend(reply, triggerServerUpdateSchema, request.body ?? {});
      if (!body) return;

      try {
        const task = await fastify.serverUpdate.startUpdate(server, body.mode);
        return reply.status(202).send({ task });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );
};
