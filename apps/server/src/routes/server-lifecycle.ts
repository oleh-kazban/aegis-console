import type { FastifyPluginAsync, FastifyReply } from 'fastify';

import { restartServerRequestSchema, stopServerRequestSchema } from '@aegis/api-contracts';

import { requireAdmin } from '../app/role-guards';
import { ConfigStorageError } from '../services/server/config-atomic-writer';
import { LifecycleError } from '../services/server/server-lifecycle.service';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError, sendServerDetail } from './servers';

type IdParams = { Params: { id: string } };

function sendLifecycleError(reply: FastifyReply, error: unknown) {
  if (error instanceof LifecycleError || error instanceof ConfigStorageError) {
    return sendApiError(reply, error.statusCode, error.errorCode, {
      message: error.message,
      params: error.params,
    });
  }
  throw error;
}

export const registerServerLifecycleRoutes: FastifyPluginAsync = async fastify => {
  // POST /api/v1/servers/:id/start - Start the DayZ server process (DSM-00162)
  fastify.post<IdParams>(
    '/:id/start',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverStart' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) {
        return;
      }
      try {
        return sendServerDetail(reply, await fastify.lifecycle.start(server.id));
      } catch (error) {
        return sendLifecycleError(reply, error);
      }
    },
  );

  // POST /api/v1/servers/:id/stop - Graceful stop via RCON #shutdown with a watchdog (DSM-00163),
  // optionally after a delay with an in-game warning (DSM-00167). The body is optional.
  fastify.post<IdParams & { Body: unknown }>(
    '/:id/stop',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverStop' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) {
        return;
      }
      const body = parseOrSend(reply, stopServerRequestSchema, request.body ?? {});
      if (!body) return;
      if (body.delaySec) request.auditNote = { details: { delaySec: body.delaySec } };
      try {
        return sendServerDetail(reply, await fastify.lifecycle.gracefulStop(server.id, body));
      } catch (error) {
        return sendLifecycleError(reply, error);
      }
    },
  );

  // POST /api/v1/servers/:id/restart - Graceful stop (now or delayed), then start (DSM-00168).
  // Returns once the stop is requested; the start runs when the process has exited.
  fastify.post<IdParams & { Body: unknown }>(
    '/:id/restart',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverRestart' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) {
        return;
      }
      const body = parseOrSend(reply, restartServerRequestSchema, request.body ?? {});
      if (!body) return;
      if (body.delaySec) request.auditNote = { details: { delaySec: body.delaySec } };
      try {
        return sendServerDetail(reply, await fastify.lifecycle.restart(server.id, body));
      } catch (error) {
        return sendLifecycleError(reply, error);
      }
    },
  );

  // POST /api/v1/servers/:id/stop/cancel - Cancel a pending delayed stop (DSM-00167)
  fastify.post<IdParams>(
    '/:id/stop/cancel',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverStopCancel' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) {
        return;
      }
      try {
        return sendServerDetail(reply, await fastify.lifecycle.cancelPendingStop(server.id));
      } catch (error) {
        return sendLifecycleError(reply, error);
      }
    },
  );

  // POST /api/v1/servers/:id/force-stop - Kill the process tree without RCON shutdown (DSM-00162)
  fastify.post<IdParams>(
    '/:id/force-stop',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverForceStop' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) {
        return;
      }
      try {
        return sendServerDetail(reply, await fastify.lifecycle.forceStop(server.id));
      } catch (error) {
        return sendLifecycleError(reply, error);
      }
    },
  );
};
