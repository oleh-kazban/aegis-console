import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { createReadStream } from 'node:fs';
import { lstat, unlink } from 'node:fs/promises';
import path from 'node:path';

import {
  deleteLogArchiveResponseSchema,
  LOG_ARCHIVE_FILE_PATTERN,
  logCleanupPreviewSchema,
  logCleanupSummarySchema,
  logRetentionPolicySchema,
  restoreLogArchiveResponseSchema,
  serverLogArchivesResponseSchema,
  serverLogStorageSchema,
  type UpdateLogRetentionPolicyDto,
  updateLogRetentionPolicySchema,
} from '@aegis/api-contracts';

import { countZipEntries, ZipArchiveInvalidError } from '../services/archive/zip-reader';
import { LogCleanupInProgressError } from '../services/logs/server-log-cleanup';
import {
  buildServerLogStorage,
  planLogCleanup,
  resolveServerArchiveDir,
  scanServerLogArchives,
  scanServerLogFiles,
} from '../services/logs/server-log-inventory';
import {
  getLogRetentionPolicy,
  upsertLogRetentionPolicy,
} from '../services/logs/server-log-retention.repo';
import { isProfilesDirIdle } from '../services/logs/server-log-shared-profiles';
import { isPathContainedWithin, safeRealpath } from '../services/server/server-path-safety';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveProfileDirectoryOrSend, sanitizeAttachmentFileName } from './server-logs.helpers';
import { resolveServerByIdOrSendError } from './servers';

function hasOverrideBody(body: unknown): boolean {
  if (body === undefined || body === null) {
    return false;
  }
  if (typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0) {
    return false;
  }
  return true;
}

export const registerServerLogRetentionRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/logs/storage - Live DayZ log, dump, and archive storage breakdown (DSM-00383)
  fastify.get<{ Params: { id: string } }>(
    '/:id/logs/storage',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const profile = resolveProfileDirectoryOrSend(reply, server);
      if (!profile) {
        return;
      }

      const archiveDir = resolveServerArchiveDir(fastify.dataPaths.logArchives, server.id);
      const storage = await buildServerLogStorage(profile.dir, archiveDir);
      return reply.send(serverLogStorageSchema.parse(storage));
    },
  );

  // POST /api/v1/servers/:id/logs/cleanup/preview - Dry-run cleanup plan (DSM-00383)
  fastify.post<{ Params: { id: string } }>(
    '/:id/logs/cleanup/preview',
    { onRequest: [fastify.authenticate], config: { audit: false } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const profile = resolveProfileDirectoryOrSend(reply, server);
      if (!profile) {
        return;
      }

      let policy: UpdateLogRetentionPolicyDto;
      if (hasOverrideBody(request.body)) {
        const parsed = parseOrSend(reply, updateLogRetentionPolicySchema, request.body);
        if (!parsed) {
          return;
        }
        policy = parsed;
      } else {
        policy = getLogRetentionPolicy(fastify.db, server.id);
      }

      const archiveDir = resolveServerArchiveDir(fastify.dataPaths.logArchives, server.id);
      const [logs, archives] = await Promise.all([
        scanServerLogFiles(profile.dir),
        scanServerLogArchives(archiveDir),
      ]);

      const plan = planLogCleanup({
        logs,
        archives,
        policy,
        serverStopped: isProfilesDirIdle(fastify.db, server, profile.dir),
      });

      return reply.send(logCleanupPreviewSchema.parse(plan.preview));
    },
  );

  // GET /api/v1/servers/:id/logs/retention - Read per-server log retention policy (DSM-00384)
  fastify.get<{ Params: { id: string } }>(
    '/:id/logs/retention',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const policy = getLogRetentionPolicy(fastify.db, server.id);
      return reply.send(logRetentionPolicySchema.parse(policy));
    },
  );

  // PUT /api/v1/servers/:id/logs/retention - Upsert per-server log retention policy (DSM-00384)
  fastify.put<{ Params: { id: string } }>(
    '/:id/logs/retention',
    { onRequest: [fastify.authenticate], config: { audit: 'logRetention' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const dto = parseOrSend(reply, updateLogRetentionPolicySchema, request.body);
      if (!dto) {
        return;
      }
      const saved = upsertLogRetentionPolicy(fastify.db, server.id, dto);
      return reply.send(logRetentionPolicySchema.parse(saved));
    },
  );

  // POST /api/v1/servers/:id/logs/cleanup - Run log archiving & pruning immediately (DSM-00384)
  fastify.post<{ Params: { id: string } }>(
    '/:id/logs/cleanup',
    { onRequest: [fastify.authenticate], config: { audit: 'logCleanup' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const profile = resolveProfileDirectoryOrSend(reply, server);
      if (!profile) {
        return;
      }

      try {
        const summary = await fastify.logCleanup.run(server, profile.dir, 'manual');
        if (summary.errors.length > 0) {
          request.log.warn(
            { serverId: server.id, errors: summary.errors },
            'Manual log cleanup completed with errors',
          );
        }
        return reply.send(logCleanupSummarySchema.parse(summary));
      } catch (err) {
        if (err instanceof LogCleanupInProgressError) {
          return sendApiError(
            reply,
            409,
            'SERVER_LOG_CLEANUP_IN_PROGRESS',
            'Log cleanup is already running for this server.',
          );
        }
        throw err;
      }
    },
  );

  // GET /api/v1/servers/:id/logs/archives - List historical daily log archives (DSM-00385)
  fastify.get<{ Params: { id: string } }>(
    '/:id/logs/archives',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const archiveDir = resolveServerArchiveDir(fastify.dataPaths.logArchives, server.id);
      const archives = await scanServerLogArchives(archiveDir);
      const totalBytes = archives.reduce((sum, item) => sum + item.sizeBytes, 0);
      const items = [];
      // One at a time: a long history must not open every archive at once.
      for (const { fileName, date, sizeBytes, createdAt, path: archivePath } of archives) {
        const fileCount = await countZipEntries(archivePath);
        items.push({ fileName, date, sizeBytes, createdAt, fileCount });
      }
      return reply.send(serverLogArchivesResponseSchema.parse({ archives: items, totalBytes }));
    },
  );

  // GET /api/v1/servers/:id/logs/archives/:fileName/download - Stream a .zip archive (DSM-00385)
  fastify.get<{ Params: { id: string; fileName: string } }>(
    '/:id/logs/archives/:fileName/download',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const resolved = await resolveRequestedArchiveOrSend(
        reply,
        fastify.dataPaths.logArchives,
        server.id,
        request.params.fileName,
      );
      if (!resolved) {
        return;
      }

      reply
        .header('Content-Type', 'application/zip')
        .header(
          'Content-Disposition',
          `attachment; filename="${sanitizeAttachmentFileName(resolved.fileName)}"`,
        )
        .header('Content-Length', String(resolved.sizeBytes))
        .header('Cache-Control', 'no-store')
        .header('X-Content-Type-Options', 'nosniff');

      return reply.send(createReadStream(resolved.path));
    },
  );

  // POST /api/v1/servers/:id/logs/archives/:fileName/restore - Unpack archive back into profiles/
  fastify.post<{ Params: { id: string; fileName: string } }>(
    '/:id/logs/archives/:fileName/restore',
    { onRequest: [fastify.authenticate], config: { audit: 'logArchiveRestore' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const profile = resolveProfileDirectoryOrSend(reply, server);
      if (!profile) {
        return;
      }
      const resolved = await resolveRequestedArchiveOrSend(
        reply,
        fastify.dataPaths.logArchives,
        server.id,
        request.params.fileName,
      );
      if (!resolved) {
        return;
      }

      request.auditNote = { target: resolved.fileName };
      const targetProfilesDir = profile.dir ?? path.resolve(server.installPath, server.profilePath);
      try {
        const result = await fastify.logCleanup.restore(server.id, {
          archivePath: resolved.path,
          archiveFileName: resolved.fileName,
          profilesDir: targetProfilesDir,
        });
        return reply.send(restoreLogArchiveResponseSchema.parse(result));
      } catch (err) {
        if (err instanceof LogCleanupInProgressError) {
          return sendApiError(
            reply,
            409,
            'SERVER_LOG_CLEANUP_IN_PROGRESS',
            'A log cleanup or restore is already running for this server.',
          );
        }
        if (err instanceof ZipArchiveInvalidError) {
          return sendApiError(reply, 422, 'SERVER_LOG_ARCHIVE_INVALID', err.message);
        }
        throw err;
      }
    },
  );

  // DELETE /api/v1/servers/:id/logs/archives/:fileName - Delete one archive (DSM-00385)
  fastify.delete<{ Params: { id: string; fileName: string } }>(
    '/:id/logs/archives/:fileName',
    { onRequest: [fastify.authenticate], config: { audit: 'logArchiveDelete' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      const resolved = await resolveRequestedArchiveOrSend(
        reply,
        fastify.dataPaths.logArchives,
        server.id,
        request.params.fileName,
      );
      if (!resolved) {
        return;
      }

      request.auditNote = { target: resolved.fileName };
      try {
        await unlink(resolved.path);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          sendApiError(
            reply,
            404,
            'SERVER_LOG_ARCHIVE_NOT_FOUND',
            `Log archive '${resolved.fileName}' was not found.`,
          );
          return;
        }
        throw err;
      }

      return reply.send(
        deleteLogArchiveResponseSchema.parse({ deleted: true, fileName: resolved.fileName }),
      );
    },
  );
};

async function resolveRequestedArchiveOrSend(
  reply: FastifyReply,
  logArchivesRoot: string,
  serverId: string,
  fileName: string,
): Promise<{ fileName: string; path: string; sizeBytes: number } | null> {
  if (!LOG_ARCHIVE_FILE_PATTERN.test(fileName)) {
    sendApiError(
      reply,
      400,
      'SERVER_LOG_ARCHIVE_INVALID',
      'Archive filename must match logs-YYYY-MM-DD.zip.',
    );
    return null;
  }

  const archiveDir = resolveServerArchiveDir(logArchivesRoot, serverId);
  const archiveDirReal = safeRealpath(archiveDir);
  if (!archiveDirReal) {
    sendApiError(
      reply,
      404,
      'SERVER_LOG_ARCHIVE_NOT_FOUND',
      `Log archive '${fileName}' was not found.`,
    );
    return null;
  }

  const candidatePath = path.join(archiveDirReal, fileName);
  if (!isPathContainedWithin(candidatePath, archiveDirReal, process.platform)) {
    sendApiError(
      reply,
      400,
      'SERVER_LOG_ARCHIVE_INVALID',
      'Archive filename must stay inside the server archive directory.',
    );
    return null;
  }

  try {
    const info = await lstat(candidatePath);
    if (info.isSymbolicLink() || !info.isFile()) {
      sendApiError(
        reply,
        404,
        'SERVER_LOG_ARCHIVE_NOT_FOUND',
        `Log archive '${fileName}' was not found.`,
      );
      return null;
    }
    return { fileName, path: candidatePath, sizeBytes: info.size };
  } catch {
    sendApiError(
      reply,
      404,
      'SERVER_LOG_ARCHIVE_NOT_FOUND',
      `Log archive '${fileName}' was not found.`,
    );
    return null;
  }
}
