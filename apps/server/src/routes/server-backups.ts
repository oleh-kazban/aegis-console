import type { FastifyPluginAsync, FastifyReply } from 'fastify';

import {
  serverBackupDeleteRequestSchema,
  serverBackupSchema,
  serverRestoreRequestSchema,
  serverWipeRequestSchema,
} from '@aegis/api-contracts';

import { auditItems } from '../app/audit';
import { requireAdmin } from '../app/role-guards';
import { ConfigStorageError } from '../services/server/config-atomic-writer';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

function sendTaskFailure(reply: FastifyReply, err: unknown) {
  // An install folder or serverDZ.cfg that cannot be read.
  if (err instanceof ConfigStorageError) {
    return sendApiError(reply, err.statusCode, err.errorCode, {
      message: err.message,
      params: err.params,
    });
  }
  return sendServiceFailure(reply, err);
}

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
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'backupCreate' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        return reply.status(202).send({ task: await fastify.serverBackups.create(server) });
      } catch (err) {
        return sendTaskFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string; backupId: string } }>(
    '/:id/backups/:backupId/restore',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'backupRestore' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const id = parseOrSend(reply, serverBackupSchema.shape.id, request.params.backupId);
      if (!id || !parseOrSend(reply, serverRestoreRequestSchema, request.body)) return;

      request.auditNote = { target: id };
      try {
        return reply.status(202).send({ task: await fastify.serverBackups.restore(server, id) });
      } catch (err) {
        return sendTaskFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/wipe',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverWipe' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      if (!parseOrSend(reply, serverWipeRequestSchema, request.body)) return;

      try {
        return reply.status(202).send({ task: await fastify.serverBackups.wipe(server) });
      } catch (err) {
        return sendTaskFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/backups/delete',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'backupDelete' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const body = parseOrSend(reply, serverBackupDeleteRequestSchema, request.body);
      if (!body) return;

      request.auditNote = auditItems(body.ids);
      const gone: string[] = [];
      try {
        const deleted = await fastify.serverBackups.remove(server.id, body.ids, id =>
          gone.push(id),
        );
        return reply.send({ deleted });
      } catch (err) {
        // A delete that fails partway has still removed files: record those.
        if (gone.length) request.auditNote = { ...auditItems(gone), partial: true };
        return sendServiceFailure(reply, err);
      }
    },
  );
};
