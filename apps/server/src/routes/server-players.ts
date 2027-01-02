import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyPluginAsync, FastifyReply } from 'fastify';

import {
  addWhitelistEntriesRequestSchema,
  banPlayerRequestSchema,
  broadcastRequestSchema,
  createServerBanRequestSchema,
  kickPlayerRequestSchema,
  playerSlotParamsSchema,
  removeServerBanParamsSchema,
  removeWhitelistEntryParamsSchema,
} from '@aegis/api-contracts';
import { serverPlayers } from '@aegis/database';

import { auditItems } from '../app/audit';
import { requireAdmin } from '../app/role-guards';
import { PlayerModerationError } from '../services/players/player-moderation.service';
import { buildPlayersResponse } from '../services/players/player-rows';
import { ConfigStorageError } from '../services/server/config-atomic-writer';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

function sendModerationError(reply: FastifyReply, err: unknown) {
  if (err instanceof PlayerModerationError) {
    return sendApiError(reply, err.statusCode, err.errorCode, { message: err.message });
  }
  if (err instanceof ConfigStorageError) {
    const statusCode = err.errorCode === 'CONFIG_PATH_INVALID' ? 400 : 500;
    return sendApiError(reply, statusCode, err.errorCode, {
      message: err.message,
      params: err.params,
    });
  }
  return sendServiceFailure(reply, err);
}

/** The last name Aegis saw for this player, else the GUID. */
function playerName(fastify: FastifyInstance, serverId: string, guid: string): string {
  const player = fastify.db
    .select({ name: serverPlayers.lastName })
    .from(serverPlayers)
    .where(and(eq(serverPlayers.serverId, serverId), eq(serverPlayers.guid, guid)))
    .get();
  return player?.name || guid;
}

export const registerServerPlayersRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/players - One row per player: live, stored, banned, listed (DSM-00368)
  fastify.get<{ Params: { id: string } }>(
    '/:id/players',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      return reply.send(
        await buildPlayersResponse(server, {
          playerList: fastify.playerList,
          roster: fastify.playerRoster,
          moderation: fastify.playerModeration,
          whitelist: fastify.playerWhitelist,
        }),
      );
    },
  );

  // POST /api/v1/servers/:id/broadcast - Send a message to all players (DSM-00196)
  fastify.post<{ Params: { id: string } }>(
    '/:id/broadcast',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'serverBroadcast' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const body = parseOrSend(reply, broadcastRequestSchema, request.body ?? {});
      if (!body) return;

      request.auditNote = { details: { message: body.message } };

      try {
        await fastify.playerModeration.broadcast(server, body.message);
        return reply.send({ sent: true });
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/players/:slot/kick - Kick a connected player (DSM-00197)
  fastify.post<{ Params: { id: string; slot: string } }>(
    '/:id/players/:slot/kick',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'playerKick' } },
    async (request, reply) => {
      const params = parseOrSend(reply, playerSlotParamsSchema, request.params);
      if (!params) return;
      const body = parseOrSend(reply, kickPlayerRequestSchema, request.body ?? {});
      if (!body) return;

      const server = resolveServerByIdOrSendError(fastify, { id: params.id }, reply);
      if (!server) return;

      request.auditNote = {
        target: playerName(fastify, server.id, body.guid),
        details: { reason: body.reason.trim() },
      };

      try {
        return reply.send(
          await fastify.playerModeration.kickPlayer(
            server,
            { slot: params.slot, guid: body.guid },
            body.reason,
          ),
        );
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/players/:slot/ban - Ban a connected player (DSM-00198)
  fastify.post<{ Params: { id: string; slot: string } }>(
    '/:id/players/:slot/ban',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'playerBan' } },
    async (request, reply) => {
      const params = parseOrSend(reply, playerSlotParamsSchema, request.params);
      if (!params) return;
      const body = parseOrSend(reply, banPlayerRequestSchema, request.body ?? {});
      if (!body) return;

      const server = resolveServerByIdOrSendError(fastify, { id: params.id }, reply);
      if (!server) return;

      request.auditNote = {
        target: playerName(fastify, server.id, body.guid),
        details: { reason: body.reason.trim(), durationMinutes: body.durationMinutes },
      };

      try {
        return reply.send(
          await fastify.playerModeration.banPlayer(
            server,
            { slot: params.slot, guid: body.guid },
            body.durationMinutes,
            body.reason,
          ),
        );
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/bans - Add an offline ban to bans.txt (DSM-00199)
  fastify.post<{ Params: { id: string } }>(
    '/:id/bans',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'playerBan' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const body = parseOrSend(reply, createServerBanRequestSchema, request.body ?? {});
      if (!body) return;

      try {
        const result = await fastify.playerModeration.addBan(server, body);
        request.auditNote = {
          target: result.ban.target,
          details: { reason: result.ban.reason, durationMinutes: body.durationMinutes },
        };
        return reply.status(201).send(result);
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );

  // DELETE /api/v1/servers/:id/bans/:target - Lift a ban from bans.txt (DSM-00199)
  fastify.delete<{ Params: { id: string; target: string } }>(
    '/:id/bans/:target',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'playerUnban' } },
    async (request, reply) => {
      const params = parseOrSend(reply, removeServerBanParamsSchema, request.params);
      if (!params) return;

      const server = resolveServerByIdOrSendError(fastify, { id: params.id }, reply);
      if (!server) return;

      try {
        const result = await fastify.playerModeration.removeBan(server, params.target);
        request.auditNote = { target: result.target };
        return reply.send(result);
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );

  // POST /api/v1/servers/:id/whitelist - Add one or more whitelist.txt entries (DSM-00204)
  fastify.post<{ Params: { id: string } }>(
    '/:id/whitelist',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'whitelistAdd' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const body = parseOrSend(reply, addWhitelistEntriesRequestSchema, request.body ?? {});
      if (!body) return;

      try {
        const result = fastify.playerWhitelist.addEntries(server, body);
        request.auditNote = auditItems(result.added.map(entry => entry.id));
        return reply.status(201).send(result);
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );

  // DELETE /api/v1/servers/:id/whitelist/:playerId - Remove an entry from whitelist.txt (DSM-00204)
  fastify.delete<{ Params: { id: string; playerId: string } }>(
    '/:id/whitelist/:playerId',
    { onRequest: [fastify.authenticate, requireAdmin], config: { audit: 'whitelistRemove' } },
    async (request, reply) => {
      const params = parseOrSend(reply, removeWhitelistEntryParamsSchema, request.params);
      if (!params) return;

      const server = resolveServerByIdOrSendError(fastify, { id: params.id }, reply);
      if (!server) return;

      try {
        request.auditNote = auditItems([params.playerId]);
        return reply.send(fastify.playerWhitelist.removeEntry(server, params.playerId));
      } catch (err) {
        return sendModerationError(reply, err);
      }
    },
  );
};
