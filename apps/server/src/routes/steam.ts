import type { FastifyPluginAsync } from 'fastify';

import {
  steamChallengeAbortSchema,
  steamChallengeResponseSchema,
  updateSteamSettingsSchema,
} from '@aegis/api-contracts';

import { requireAdmin } from '../app/role-guards';
import { sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

const adminOnly = (fastify: Parameters<FastifyPluginAsync>[0]) => ({
  onRequest: [fastify.authenticate, requireAdmin],
});

export const registerSteamRoutes: FastifyPluginAsync = async fastify => {
  const { steamSettingsService: service } = fastify;

  // GET /api/v1/settings/steam
  fastify.get('/', adminOnly(fastify), async (request, reply) => {
    return reply.send(await service.get());
  });

  // PATCH /api/v1/settings/steam
  fastify.patch(
    '/',
    { ...adminOnly(fastify), config: { audit: 'steamSettings' } },
    async (request, reply) => {
      const data = parseOrSend(reply, updateSteamSettingsSchema, request.body);
      if (!data) return;
      try {
        return reply.send(await service.update(data));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/settings/steam/session/clear
  fastify.post(
    '/session/clear',
    { ...adminOnly(fastify), config: { audit: 'steamSessionClear' } },
    async (request, reply) => {
      try {
        return reply.send(await service.clearSession());
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/settings/steam/session/login
  fastify.post(
    '/session/login',
    { ...adminOnly(fastify), config: { audit: 'steamSignIn' } },
    async (request, reply) => {
      try {
        return reply.send(await service.startLogin());
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/settings/steam/challenge/respond
  fastify.post(
    '/challenge/respond',
    { ...adminOnly(fastify), config: { audit: 'steamChallengeAnswer' } },
    async (request, reply) => {
      const parsed = parseOrSend(reply, steamChallengeResponseSchema, request.body);
      if (!parsed) return;
      try {
        return reply.send(await service.respondToChallenge(parsed.challengeId, parsed.code));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/settings/steam/challenge/abort
  fastify.post(
    '/challenge/abort',
    { ...adminOnly(fastify), config: { audit: 'steamChallengeAbort' } },
    async (request, reply) => {
      const parsed = parseOrSend(reply, steamChallengeAbortSchema, request.body);
      if (!parsed) return;
      try {
        return reply.send(await service.abortChallenge(parsed.challengeId));
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/settings/steam/diagnostics
  fastify.post(
    '/diagnostics',
    { ...adminOnly(fastify), config: { audit: false } },
    async (request, reply) => {
      try {
        return reply.send(await service.runDiagnostics());
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // GET /api/v1/settings/steam/health (DSM-00344: readable by any signed-in operator for gating/banner)
  fastify.get('/health', { onRequest: [fastify.authenticate] }, async (_request, reply) => {
    return reply.send(await service.getHealth());
  });

  // POST /api/v1/settings/steam/detect (DSM-00342)
  fastify.post(
    '/detect',
    { ...adminOnly(fastify), config: { audit: false } },
    async (_request, reply) => {
      try {
        return reply.send(await service.detectSteamCmd());
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );

  // POST /api/v1/settings/steam/install (DSM-00343)
  fastify.post(
    '/install',
    { ...adminOnly(fastify), config: { audit: 'steamcmdInstall' } },
    async (_request, reply) => {
      try {
        return reply.send(await service.installSteamCmd());
      } catch (err) {
        return sendServiceFailure(reply, err);
      }
    },
  );
};
