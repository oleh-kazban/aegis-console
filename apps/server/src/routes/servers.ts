import type { FastifyInstance, FastifyPluginAsync, FastifyReply } from 'fastify';
import { rm } from 'node:fs/promises';

import {
  createServerSchema,
  diskQueryPortRequestSchema,
  serverIdParamSchema,
  type ServerWarningDto,
  updateServerSchema,
  type ValidateServerPathsRequestDto,
  validateServerPathsRequestSchema,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import { requireAdmin } from '../app/role-guards';
import { resolveServerArchiveDir } from '../services/logs/server-log-inventory';
import { toServerDetailDto, toServerSummaryDto } from '../services/server/server.mapper';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

export function sendServerDetail(
  reply: FastifyReply,
  s: Server,
  statusCode: 200 | 201 = 200,
  warnings?: ServerWarningDto[],
) {
  try {
    return reply.status(statusCode).send(toServerDetailDto(s, warnings));
  } catch (err) {
    return sendServiceFailure(reply, err);
  }
}

export function resolveServerByIdOrSendError(
  fastify: FastifyInstance,
  params: unknown,
  reply: FastifyReply,
): Server | null {
  const paramResult = parseOrSend(reply, serverIdParamSchema, params);
  if (!paramResult) return null;

  const { id } = paramResult;
  const server = fastify.serverService.get(id);

  if (!server) {
    sendApiError(reply, 404, 'SERVER_NOT_FOUND', {
      message: `Server with ID '${id}' not found`,
      params: { id },
    });
    return null;
  }

  return server;
}

export const registerServersRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers - List all servers
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (_request, reply) => {
    return reply.send(fastify.serverService.list().map(toServerSummaryDto));
  });

  // GET /api/v1/servers/:id - Get server detail
  fastify.get<{ Params: { id: string } }>(
    '/:id',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const s = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!s) {
        return;
      }

      return sendServerDetail(reply, s);
    },
  );

  // POST /api/v1/servers - Create new server
  fastify.post(
    '/',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverAdd' } },
    async (request, reply) => {
      const data = parseOrSend(reply, createServerSchema, request.body);
      if (!data) return;

      try {
        const { server, warnings } = fastify.serverService.create(data, request.log);
        request.auditNote = { server: { id: server.id, name: server.name } };
        return sendServerDetail(reply, server, 201, warnings);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/servers/disk-query-port - Read-only; POST keeps the path out of URLs and logs
  fastify.post(
    '/disk-query-port',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: false } },
    async (request, reply) => {
      const data = parseOrSend(reply, diskQueryPortRequestSchema, request.body);
      if (!data) return;

      try {
        return reply.send({
          queryPort: fastify.serverService.readDiskQueryPort(data.installPath),
        });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // PATCH /api/v1/servers/:id - Update server
  fastify.patch<{ Params: { id: string } }>(
    '/:id',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverEdit' } },
    async (request, reply) => {
      const existing = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!existing) {
        return;
      }

      const data = parseOrSend(reply, updateServerSchema, request.body);
      if (!data) return;

      try {
        const previousName = existing.name;
        const updated = fastify.serverService.update(existing, data, request.log);
        if (updated.name !== previousName) request.auditNote = { target: updated.name };
        return sendServerDetail(reply, updated);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // DELETE /api/v1/servers/:id - Delete server
  fastify.delete<{ Params: { id: string } }>(
    '/:id',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverDelete' } },
    async (request, reply) => {
      const existing = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!existing) {
        return;
      }

      try {
        fastify.serverService.remove(existing);
      } catch (err) {
        return sendServiceFailure(reply, err);
      }

      // Best-effort cleanup of archived logs owned by the deleted server.
      try {
        const archiveDir = resolveServerArchiveDir(fastify.dataPaths.logArchives, existing.id);
        await rm(archiveDir, { recursive: true, force: true });
      } catch (err) {
        fastify.log.warn(
          { err, serverId: existing.id },
          'Failed to remove log archive directory for deleted server',
        );
      }

      return reply.send({ success: true });
    },
  );

  // POST /api/v1/servers/:id/validate-paths - Non-mutating filesystem validation & mission discovery
  fastify.post<{ Params: { id: string } }>(
    '/:id/validate-paths',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: false } },
    async (request, reply) => {
      const existing = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!existing) {
        return;
      }

      let overrides: ValidateServerPathsRequestDto = {};
      if (request.body !== undefined) {
        const parsed = parseOrSend(reply, validateServerPathsRequestSchema, request.body);
        if (!parsed) return;
        overrides = parsed;
      }

      return reply.send(fastify.serverService.validatePaths(existing, overrides));
    },
  );
};
