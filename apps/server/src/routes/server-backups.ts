import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { Readable } from 'node:stream';

import {
  serverBackupDeleteRequestSchema,
  serverBackupRetentionSchema,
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
  const downloads = new Set<Readable>();
  // A download of several GB must not hold up the shutdown.
  fastify.addHook('preClose', async () => {
    for (const stream of downloads) stream.destroy();
  });

  fastify.get<{ Params: { id: string } }>(
    '/:id/backups',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      return reply.send({
        backups: await fastify.serverBackups.list(server.id),
        keepLast: fastify.serverBackups.keepLast(server.id),
      });
    },
  );

  fastify.put<{ Params: { id: string } }>(
    '/:id/backups/retention',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'backupRetention' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const body = parseOrSend(reply, serverBackupRetentionSchema, request.body);
      if (!body) return;

      fastify.serverBackups.setKeepLast(server.id, body.keepLast);
      request.auditNote = { target: String(body.keepLast ?? 'all') };
      return reply.send({ keepLast: fastify.serverBackups.keepLast(server.id) });
    },
  );

  fastify.post<{ Params: { id: string; backupId: string } }>(
    '/:id/backups/:backupId/download-ticket',
    // The download itself is the audited action.
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: false } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const id = parseOrSend(reply, serverBackupSchema.shape.id, request.params.backupId);
      if (!id) return;

      try {
        // So a missing backup is reported here, where the page can show it.
        const { handle } = await fastify.serverBackups.openDownload(server.id, id);
        await handle.close();
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
      const { sub, username, role, sid } = request.user;
      const { ticket } = fastify.downloadTickets.issue({
        sub,
        username,
        role,
        sid,
        resource: `${server.id}/${id}`,
      });
      return reply.send({ ticket });
    },
  );

  fastify.get<{ Params: { id: string; backupId: string } }>(
    '/:id/backups/:backupId/download',
    { onRequest: [fastify.authenticateDownload, requireAdmin], exposeHeadRoute: false },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const id = parseOrSend(reply, serverBackupSchema.shape.id, request.params.backupId);
      if (!id) return;

      let download;
      try {
        download = await fastify.serverBackups.openDownload(server.id, id);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
      fastify.auditLog.record({
        action: 'backupDownload',
        actorType: 'user',
        actor: request.user.username,
        serverId: server.id,
        serverName: server.name,
        target: id,
      });
      const stream = download.handle.createReadStream();
      downloads.add(stream);
      stream.once('close', () => downloads.delete(stream));
      return reply
        .header('Content-Type', 'application/zip')
        .header('Content-Length', download.sizeBytes)
        .header('Content-Disposition', `attachment; filename="${id}"`)
        .header('Cache-Control', 'no-store')
        .send(stream);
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
