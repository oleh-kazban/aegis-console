import type { FastifyPluginAsync } from 'fastify';
import { createReadStream } from 'node:fs';

import {
  isServerActiveStatus,
  serverAdmEventsQuerySchema,
  serverAdmEventsResponseSchema,
  serverLogAlertsResponseSchema,
  serverLogFileQuerySchema,
  serverLogFilesResponseSchema,
  serverLogSearchQuerySchema,
  serverLogSearchResponseSchema,
  serverLogSummaryResponseSchema,
  serverLogTailSchema,
} from '@aegis/api-contracts';

import { readAdmEvents } from '../services/logs/server-adm-events';
import {
  findNewestLogFile,
  listLogFiles,
  LOG_KIND_CONFIG,
  type LogFileInfo,
  readLogTail,
} from '../services/logs/server-log';
import { buildIncidentSnapshot } from '../services/logs/server-log-incident';
import { InvalidSearchRegexError, searchLogFile } from '../services/logs/server-log-search';
import { summarizeLogFile } from '../services/logs/server-log-summary';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import {
  type LogParams,
  resolveLogFileOrNewest,
  resolveLogTarget,
  resolveProfileDirectoryOrSend,
  resolveRequestedLogFile,
  sanitizeAttachmentFileName,
  toLogFileDto,
  withRequestAbort,
} from './server-logs.helpers';
import { registerServerLogStreamRoute } from './server-logs.stream';
import { resolveServerByIdOrSendError } from './servers';

export const registerServerLogRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/logs/incident-export - Redacted RPT + Script + Crash snapshot (Tier 2)
  fastify.get<{ Params: { id: string } }>(
    '/:id/logs/incident-export',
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

      const snapshot = await buildIncidentSnapshot({ server, profilesDir: profile.dir });
      reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .header(
          'Content-Disposition',
          `attachment; filename="${sanitizeAttachmentFileName(snapshot.fileName)}"`,
        )
        .header('Cache-Control', 'no-store')
        .header('X-Content-Type-Options', 'nosniff');

      return reply.send(snapshot.body);
    },
  );

  // GET /api/v1/servers/:id/logs/alerts - Recent in-memory log alerts, newest first (Tier 3)
  fastify.get<{ Params: { id: string } }>(
    '/:id/logs/alerts',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      return reply.send(
        serverLogAlertsResponseSchema.parse({
          alerts: fastify.logMonitor.getAlerts(server.id),
        }),
      );
    },
  );

  // DELETE /api/v1/servers/:id/logs/alerts - Clear in-memory log alerts for a server (Tier 3)
  fastify.delete<{ Params: { id: string } }>(
    '/:id/logs/alerts',
    { onRequest: [fastify.authenticate], config: { audit: 'logAlertsClear' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, { id: request.params.id }, reply);
      if (!server) {
        return;
      }
      fastify.logMonitor.clearAlerts(server.id);
      return reply.send(serverLogAlertsResponseSchema.parse({ alerts: [] }));
    },
  );

  // GET /api/v1/servers/:id/logs/:kind/files - List available log files, newest first (DSM-00117)
  fastify.get<LogParams>(
    '/:id/logs/:kind/files',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const target = resolveLogTarget(fastify, request.params, reply);
      if (!target) {
        return;
      }
      const { pattern } = LOG_KIND_CONFIG[target.kind];
      const files = target.dir ? await listLogFiles(target.dir, pattern) : [];
      const activeFile =
        isServerActiveStatus(target.server.status) && files.length > 0 ? files[0].name : null;

      return reply.send(
        serverLogFilesResponseSchema.parse({
          kind: target.kind,
          files: files.map(toLogFileDto),
          activeFile,
        }),
      );
    },
  );

  // GET /api/v1/servers/:id/logs/:kind?file= - Tail of the newest (or selected) log file
  fastify.get<LogParams>(
    '/:id/logs/:kind',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const query = parseOrSend(reply, serverLogFileQuerySchema, request.query);
      if (!query) {
        return;
      }
      const target = resolveLogTarget(fastify, request.params, reply);
      if (!target) {
        return;
      }

      const { pattern } = LOG_KIND_CONFIG[target.kind];
      const active = isServerActiveStatus(target.server.status);
      let file: LogFileInfo | null;
      let live: boolean;

      if (query.file !== undefined) {
        file = await resolveRequestedLogFile(reply, target, query.file);
        if (!file) {
          return;
        }
        const newest = target.dir ? await findNewestLogFile(target.dir, pattern) : null;
        live = active && newest?.name === file.name;
      } else {
        file = target.dir ? await findNewestLogFile(target.dir, pattern) : null;
        live = active;
      }

      const tail = file
        ? await readLogTail(file.path, file.size)
        : { lines: [], offset: 0, truncated: false, firstLineNumber: 1, totalLines: 0 };

      return reply.send(
        serverLogTailSchema.parse({
          kind: target.kind,
          file: file ? toLogFileDto(file) : null,
          ...tail,
          live,
        }),
      );
    },
  );

  // GET /api/v1/servers/:id/logs/:kind/download?file= - Stream raw log file download (DSM-00211)
  fastify.get<LogParams>(
    '/:id/logs/:kind/download',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const query = parseOrSend(reply, serverLogFileQuerySchema, request.query);
      if (!query) {
        return;
      }
      const target = resolveLogTarget(fastify, request.params, reply);
      if (!target) {
        return;
      }

      const resolved = await resolveLogFileOrNewest(reply, target, query.file);
      if (!resolved) {
        return;
      }
      const { file } = resolved;
      if (!file) {
        return sendApiError(reply, 404, 'SERVER_LOG_NOT_FOUND', {
          message: `No ${LOG_KIND_CONFIG[target.kind].label} log file was found.`,
          params: { name: target.server.name },
        });
      }

      reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .header(
          'Content-Disposition',
          `attachment; filename="${sanitizeAttachmentFileName(file.name)}"`,
        )
        .header('Cache-Control', 'no-store')
        .header('X-Content-Type-Options', 'nosniff');

      return reply.send(createReadStream(file.path));
    },
  );

  // GET /api/v1/servers/:id/logs/:kind/search - Reverse-chunk streaming search (DSM-00117)
  fastify.get<LogParams>(
    '/:id/logs/:kind/search',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const query = parseOrSend(reply, serverLogSearchQuerySchema, request.query);
      if (!query) {
        return;
      }
      const target = resolveLogTarget(fastify, request.params, reply);
      if (!target) {
        return;
      }

      const resolved = await resolveLogFileOrNewest(reply, target, query.file);
      if (!resolved) {
        return;
      }
      const { file } = resolved;

      if (!file) {
        return reply.send(
          serverLogSearchResponseSchema.parse({
            kind: target.kind,
            file: null,
            matches: [],
            matchCount: 0,
            truncated: false,
            scannedBytes: 0,
          }),
        );
      }

      try {
        const result = await withRequestAbort(request, signal =>
          searchLogFile({
            filePath: file.path,
            fileSize: file.size,
            query: query.q,
            mode: query.mode,
            caseSensitive: query.caseSensitive,
            severity: query.severity,
            context: query.context,
            limit: query.limit,
            signal,
          }),
        );

        return reply.send(
          serverLogSearchResponseSchema.parse({
            kind: target.kind,
            file: toLogFileDto(file),
            ...result,
          }),
        );
      } catch (error) {
        if (!(error instanceof InvalidSearchRegexError)) throw error;
        return sendApiError(reply, 400, 'SERVER_LOG_SEARCH_REGEX_INVALID', error.message);
      }
    },
  );

  // GET /api/v1/servers/:id/logs/:kind/summary?file= - Deduplicated issues & diagnostics (Tier 2)
  fastify.get<LogParams>(
    '/:id/logs/:kind/summary',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const query = parseOrSend(reply, serverLogFileQuerySchema, request.query);
      if (!query) {
        return;
      }
      const target = resolveLogTarget(fastify, request.params, reply);
      if (!target) {
        return;
      }

      const resolved = await resolveLogFileOrNewest(reply, target, query.file);
      if (!resolved) {
        return;
      }
      const { file } = resolved;

      if (!file) {
        return reply.send(
          serverLogSummaryResponseSchema.parse({
            kind: target.kind,
            file: null,
            errorCount: 0,
            warningCount: 0,
            issues: [],
            diagnostics: [],
            truncated: false,
            scannedBytes: 0,
          }),
        );
      }

      const result = await withRequestAbort(request, signal =>
        summarizeLogFile({ filePath: file.path, fileSize: file.size, signal }),
      );
      return reply.send(
        serverLogSummaryResponseSchema.parse({
          kind: target.kind,
          file: toLogFileDto(file),
          ...result,
        }),
      );
    },
  );

  // GET /api/v1/servers/:id/logs/adm/events - Structured ADM activity & combat feed (Tier 2)
  fastify.get<{ Params: { id: string } }>(
    '/:id/logs/adm/events',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const query = parseOrSend(reply, serverAdmEventsQuerySchema, request.query);
      if (!query) {
        return;
      }
      const target = resolveLogTarget(fastify, { id: request.params.id, kind: 'adm' }, reply);
      if (!target) {
        return;
      }

      const resolved = await resolveLogFileOrNewest(reply, target, query.file);
      if (!resolved) {
        return;
      }
      const { file } = resolved;

      if (!file) {
        return reply.send(
          serverAdmEventsResponseSchema.parse({
            file: null,
            events: [],
            truncated: false,
            scannedBytes: 0,
          }),
        );
      }

      const result = await withRequestAbort(request, signal =>
        readAdmEvents({
          filePath: file.path,
          fileSize: file.size,
          types: query.types,
          player: query.player,
          limit: query.limit,
          signal,
        }),
      );
      return reply.send(
        serverAdmEventsResponseSchema.parse({
          file: toLogFileDto(file),
          ...result,
        }),
      );
    },
  );

  registerServerLogStreamRoute(fastify);
};
