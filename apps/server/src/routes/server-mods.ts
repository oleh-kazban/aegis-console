import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyPluginAsync, FastifyReply } from 'fastify';
import path from 'node:path';

import {
  addServerModSchema,
  batchAddServerModsSchema,
  batchDownloadModsSchema,
  type DeleteServerModQueryDto,
  deleteServerModQuerySchema,
  type ExportServerModsQueryDto,
  exportServerModsQuerySchema,
  importServerModsSchema,
  modIdParamSchema,
  reorderServerModsSchema,
  replaceRealFoldersSchema,
  updateServerModSchema,
  verifyServerModsSchema,
} from '@aegis/api-contracts';
import { type Server, type ServerMod, servers } from '@aegis/database';

import { auditItems } from '../app/audit';
import { requireAdmin } from '../app/role-guards';
import { toServerModDto } from '../services/server/mod.mapper';
import { safeLstat } from '../services/server/server-path-safety';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

export { compileModLaunchParams, computeModSyncStatus } from '../services/server/mod.mapper';

function resolveServerAndModOrSendError(
  fastify: FastifyInstance,
  params: unknown,
  reply: FastifyReply,
): { server: Server; mod: ServerMod } | null {
  const parsed = parseOrSend(reply, modIdParamSchema, params);
  if (!parsed) return null;

  const server = fastify.db.select().from(servers).where(eq(servers.id, parsed.id)).get();
  if (!server) {
    sendApiError(reply, 404, 'SERVER_NOT_FOUND', {
      message: `Server with ID '${parsed.id}' not found`,
      params: { id: parsed.id },
    });
    return null;
  }

  const mod = fastify.modService.findInServer(parsed.id, parsed.modId);
  if (!mod) {
    sendApiError(reply, 404, 'MOD_NOT_FOUND', {
      message: `Mod with ID '${parsed.modId}' not found on server '${server.name}'`,
      params: { modId: parsed.modId, serverId: server.id },
    });
    return null;
  }

  return { server, mod };
}

export const registerServerModsRoutes: FastifyPluginAsync = async fastify => {
  const { modService } = fastify;

  fastify.get<{ Params: { id: string } }>(
    '/:id/mods',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      return reply.send(modService.getList(server.id));
    },
  );

  fastify.get<{ Params: { id: string }; Querystring: ExportServerModsQueryDto }>(
    '/:id/mods/export-preset',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const query = parseOrSend(reply, exportServerModsQuerySchema, request.query);
      if (!query) return;

      return reply.send(modService.exportPreset(server.id, query.includeDisabled));
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/mods',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modAdd' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        modService.assertConfigUnlocked(server);
        const data = parseOrSend(reply, addServerModSchema, request.body);
        if (!data) return;

        const mod = modService.add(server, data);
        request.auditNote = { target: mod.name };
        return reply.status(201).send(toServerModDto(mod));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/mods/batch',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modAdd' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        modService.assertConfigUnlocked(server);
        const data = parseOrSend(reply, batchAddServerModsSchema, request.body);
        if (!data) return;

        const result = modService.addBatch(server, data);
        request.auditNote = auditItems(result.added.map(mod => mod.name));
        return reply.status(201).send(result);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/mods/import',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modImport' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        modService.assertConfigUnlocked(server);
        const data = parseOrSend(reply, importServerModsSchema, request.body);
        if (!data) return;

        const result = await modService.importPreset(server, data);
        const { target, details } = auditItems(result.added.map(mod => mod.name));
        const { removedCount } = result;
        request.auditNote = {
          target,
          details: { ...details, ...(removedCount ? { removedCount } : {}) },
        };
        return reply.status(201).send(result);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.patch<{ Params: { id: string; modId: string } }>(
    '/:id/mods/:modId',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modEdit' } },
    async (request, reply) => {
      const resolved = resolveServerAndModOrSendError(fastify, request.params, reply);
      if (!resolved) return;

      const { server, mod } = resolved;
      try {
        modService.assertConfigUnlocked(server);
        const data = parseOrSend(reply, updateServerModSchema, request.body);
        if (!data) return;

        const current = data.markSynced ? await modService.refreshWorkshopMod(mod) : mod;
        const updated = modService.update(server, current, data);
        request.auditNote = { target: updated.name };
        return reply.send(toServerModDto(updated));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.delete<{ Params: { id: string; modId: string }; Querystring: DeleteServerModQueryDto }>(
    '/:id/mods/:modId',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modDelete' } },
    async (request, reply) => {
      const resolved = resolveServerAndModOrSendError(fastify, request.params, reply);
      if (!resolved) return;

      const query = parseOrSend(reply, deleteServerModQuerySchema, request.query);
      if (!query) return;

      const { server, mod } = resolved;
      try {
        modService.assertConfigUnlocked(server);
        modService.remove(server, mod, { deleteCache: query.deleteCache });
        request.auditNote = { target: mod.name };
        return reply.send({ success: true });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.put<{ Params: { id: string } }>(
    '/:id/mods/reorder',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modReorder' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        modService.assertConfigUnlocked(server);
        const parsed = parseOrSend(reply, reorderServerModsSchema, request.body);
        if (!parsed) return;

        request.auditNote = { details: { count: parsed.modIds.length } };
        return reply.send(modService.reorder(server, parsed.modIds));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/mods/check-updates',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: false } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      try {
        return reply.send(await modService.checkUpdates(server));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/mods/:modId/download (DSM-00335)
  fastify.post<{ Params: { id: string; modId: string } }>(
    '/:id/mods/:modId/download',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modDownload' } },
    async (request, reply) => {
      const resolved = resolveServerAndModOrSendError(fastify, request.params, reply);
      if (!resolved) return;

      try {
        const task = await fastify.modSync.downloadMod(resolved.server, resolved.mod);
        request.auditNote = { target: resolved.mod.name };
        return reply.status(202).send({ task });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/mods/download-batch (DSM-00375)
  fastify.post<{ Params: { id: string } }>(
    '/:id/mods/download-batch',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modDownload' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const body = parseOrSend(reply, batchDownloadModsSchema, request.body ?? {});
      if (!body) return;

      try {
        const task = await fastify.modSync.downloadBatch(server, body);
        request.auditNote = auditItems((task.progress?.items ?? []).map(item => item.name));
        return reply.status(202).send({ task });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/mods/replace-real-folders
  fastify.post<{ Params: { id: string } }>(
    '/:id/mods/replace-real-folders',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modReplaceFolders' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const body = parseOrSend(reply, replaceRealFoldersSchema, request.body);
      if (!body) return;

      try {
        const result = await fastify.modReplace.replace(server, body.modIds);
        // A failed item changed the disk too when its backup folder is still there: the link stayed
        // (the key step failed) or the original could not be restored.
        const changed = result.results.filter(
          item =>
            item.outcome === 'replaced' ||
            item.outcome === 'awaiting_download' ||
            (item.backupName && safeLstat(path.join(server.installPath, item.backupName)).exists),
        );
        request.auditNote = changed.length
          ? auditItems(changed.map(item => item.name))
          : { action: false };
        return reply.send(result);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/mods/verify (DSM-00379)
  fastify.post<{ Params: { id: string } }>(
    '/:id/mods/verify',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'modVerify' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const body = parseOrSend(reply, verifyServerModsSchema, request.body ?? {});
      if (!body) return;

      try {
        const task = await fastify.modSync.verifyMods(server, body);
        request.auditNote = auditItems((task.progress?.items ?? []).map(item => item.name));
        return reply.status(202).send({ task });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );
};
