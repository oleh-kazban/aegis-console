import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyPluginAsync, FastifyReply } from 'fastify';

import {
  createRestartScheduleSchema,
  restartScheduleIdParamSchema,
  updateRestartScheduleSchema,
} from '@aegis/api-contracts';
import { type Server, type ServerRestartSchedule, servers } from '@aegis/database';

import { requireAdmin } from '../app/role-guards';
import { toRestartScheduleDto } from '../services/server/restart-schedule.service';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

function resolveServerAndScheduleOrSendError(
  fastify: FastifyInstance,
  params: unknown,
  reply: FastifyReply,
): { server: Server; schedule: ServerRestartSchedule } | null {
  const parsed = parseOrSend(reply, restartScheduleIdParamSchema, params);
  if (!parsed) return null;

  const server = fastify.db.select().from(servers).where(eq(servers.id, parsed.id)).get();
  if (!server) {
    sendApiError(reply, 404, 'SERVER_NOT_FOUND', {
      message: `Server with ID '${parsed.id}' not found`,
      params: { id: parsed.id },
    });
    return null;
  }

  const schedule = fastify.restartScheduleService.findInServer(parsed.id, parsed.scheduleId);
  if (!schedule) {
    sendApiError(reply, 404, 'RESTART_SCHEDULE_NOT_FOUND', {
      message: `Restart schedule with ID '${parsed.scheduleId}' not found on server '${server.name}'`,
      params: { scheduleId: parsed.scheduleId, serverId: server.id },
    });
    return null;
  }

  return { server, schedule };
}

export const registerServerRestartSchedulesRoutes: FastifyPluginAsync = async fastify => {
  const { restartScheduleService } = fastify;

  fastify.get<{ Params: { id: string } }>(
    '/:id/restart-schedules',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      return reply.send(restartScheduleService.list(server));
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/:id/restart-schedules',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;

      const data = parseOrSend(reply, createRestartScheduleSchema, request.body);
      if (!data) return;

      try {
        return reply
          .status(201)
          .send(toRestartScheduleDto(restartScheduleService.create(server, data)));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.patch<{ Params: { id: string; scheduleId: string } }>(
    '/:id/restart-schedules/:scheduleId',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const resolved = resolveServerAndScheduleOrSendError(fastify, request.params, reply);
      if (!resolved) return;

      const data = parseOrSend(reply, updateRestartScheduleSchema, request.body);
      if (!data) return;

      try {
        const updated = await restartScheduleService.update(
          resolved.server,
          resolved.schedule,
          data,
        );
        return reply.send(toRestartScheduleDto(updated));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  fastify.delete<{ Params: { id: string; scheduleId: string } }>(
    '/:id/restart-schedules/:scheduleId',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const resolved = resolveServerAndScheduleOrSendError(fastify, request.params, reply);
      if (!resolved) return;

      try {
        await restartScheduleService.remove(resolved.schedule);
        return reply.send({ success: true });
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );
};
