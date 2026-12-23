import type { FastifyPluginAsync } from 'fastify';

import { serverBackupDeleteRequestSchema } from '@aegis/api-contracts';

import { requireAdmin } from '../app/role-guards';
import { ConfigStorageError } from '../services/server/config-atomic-writer';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

export const registerServerBackupRoutes: FastifyPluginAsync = async fastify => {
  fastify.get<{ Params: { id: string } }>(
    '/:id/backups',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      return reply.send({ backups: await fastify.serverBackups.list(server.id) });
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/backups',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        return reply.status(202).send({ task: await fastify.serverBackups.create(server) });
      } catch (err) {
        // An install folder or serverDZ.cfg that cannot be read.
        if (err instanceof ConfigStorageError) {
          return sendApiError(reply, err.statusCode, err.errorCode, {
            message: err.message,
            params: err.params,
          });
        }
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/backups/delete',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const body = parseOrSend(reply, serverBackupDeleteRequestSchema, request.body);
      if (!body) return;

      try {
        return reply.send({
          deleted: await fastify.serverBackups.remove(server.id, body.ids),
        });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );
};
