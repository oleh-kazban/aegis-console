import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';

import {
  STEAM_APP_IDS,
  workshopLookupRequestSchema,
  workshopSearchQuerySchema,
} from '@aegis/api-contracts';
import { decryptVaultSecret, resolveVaultKey, steamSettings } from '@aegis/database';

import { requireAdmin } from '../app/role-guards';
import { SteamWorkshopError, steamWorkshopService } from '../services/steam/steam-workshop.service';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

export const registerWorkshopRoutes: FastifyPluginAsync = async fastify => {
  const adminRoute = { onRequest: [fastify.authenticate, requireAdmin] };

  fastify.post('/lookup', { ...adminRoute, config: { audit: false } }, async (request, reply) => {
    const body = parseOrSend(reply, workshopLookupRequestSchema, request.body);
    if (!body) return;

    const settings = fastify.db
      .select()
      .from(steamSettings)
      .where(eq(steamSettings.id, 'default'))
      .get();
    const workshopAppId = settings?.workshopAppId ?? STEAM_APP_IDS.DAYZ_WORKSHOP;

    try {
      const result = await steamWorkshopService.lookupWorkshop(body.input, workshopAppId);
      return reply.send(result);
    } catch (err) {
      if (err instanceof SteamWorkshopError) {
        return sendApiError(reply, err.statusCode, err.errorCode, {
          message: err.message,
          params: err.params,
        });
      }
      throw err;
    }
  });

  fastify.get('/search', adminRoute, async (request, reply) => {
    const query = parseOrSend(reply, workshopSearchQuerySchema, request.query);
    if (!query) return;

    const settings = fastify.db
      .select()
      .from(steamSettings)
      .where(eq(steamSettings.id, 'default'))
      .get();

    if (!settings?.steamWebApiKeyEncrypted) {
      return sendApiError(reply, 400, 'STEAM_WEB_API_KEY_REQUIRED', {
        message:
          'A Steam Web API Key must be configured in Steam Settings before searching the Workshop.',
      });
    }

    let apiKey: string;
    try {
      apiKey = decryptVaultSecret(settings.steamWebApiKeyEncrypted, resolveVaultKey());
    } catch {
      return sendApiError(reply, 500, 'VAULT_KEY_UNAVAILABLE', {
        message: 'Failed to decrypt stored Steam Web API Key.',
      });
    }

    try {
      const result = await steamWorkshopService.searchWorkshop({
        apiKey,
        query: query.q,
        page: query.page,
        pageSize: query.pageSize,
        workshopAppId: settings.workshopAppId,
      });
      return reply.send(result);
    } catch (err) {
      if (err instanceof SteamWorkshopError) {
        return sendApiError(reply, err.statusCode, err.errorCode, {
          message: err.message,
          params: err.params,
        });
      }
      throw err;
    }
  });
};
