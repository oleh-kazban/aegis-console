import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { MAP_LAYER_ID_REGEX, MAP_PACK_ID_REGEX } from '@aegis/api-contracts';

import { requireAdmin } from '../app/role-guards';
import { ServiceError } from '../services/service-error';
import { sendApiError } from '../utils/api-error';

const MAX_MAP_PACK_ZIP_BYTES = 250 * 1024 * 1024; // 250 MB

const mapIdParamSchema = z.object({
  mapId: z.string().regex(MAP_PACK_ID_REGEX),
});

const tileParamsSchema = z.object({
  mapId: z.string().regex(MAP_PACK_ID_REGEX),
  layer: z.string().regex(MAP_LAYER_ID_REGEX),
  z: z.coerce.number().int().min(0).max(10),
  xy: z.string().regex(/^\d{1,4}_\d{1,4}$/),
});

const serverIdParamSchema = z.object({
  id: z.uuid(),
});

function handleError(reply: FastifyReply, err: unknown) {
  if (err instanceof ServiceError) {
    return sendApiError(reply, err.statusCode, err.errorCode, {
      message: err.message,
      params: err.params,
    });
  }
  throw err;
}

/** Map pack management & tile serving routes mounted at `/api/v1/maps`. */
export async function registerMapsRoutes(app: FastifyInstance) {
  const guard = [app.authenticate, requireAdmin];

  app.addContentTypeParser(
    ['application/zip', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_MAP_PACK_ZIP_BYTES },
    (_req, body, done) => {
      done(null, body);
    },
  );

  app.get('/', { onRequest: guard }, async (_request, reply) => {
    const maps = app.mapPacks.listPacks();
    return reply.status(200).send({ maps });
  });

  app.post(
    '/import',
    { onRequest: guard, bodyLimit: MAX_MAP_PACK_ZIP_BYTES },
    async (request, reply) => {
      try {
        const body = request.body;
        if (!Buffer.isBuffer(body)) {
          return sendApiError(
            reply,
            400,
            'MAP_PACK_INVALID',
            'Expected a ZIP binary payload (Content-Type: application/zip).',
          );
        }
        const imported = app.mapPacks.importPackZip(body);
        return reply.status(201).send(imported);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.delete('/:mapId', { onRequest: guard }, async (request, reply) => {
    const parsed = mapIdParamSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 404, 'MAP_PACK_NOT_FOUND', 'Map pack was not found.');
    }
    try {
      app.mapPacks.deletePack(parsed.data.mapId);
      return reply.status(204).send();
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get('/:mapId/landmarks', { onRequest: guard }, async (request, reply) => {
    const parsed = mapIdParamSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 404, 'MAP_PACK_NOT_FOUND', 'Map pack was not found.');
    }
    try {
      const landmarks = app.mapPacks.getLandmarks(parsed.data.mapId);
      return reply.status(200).send({ mapId: parsed.data.mapId, landmarks });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get('/:mapId/tiles/:layer/:z/:xy', { onRequest: guard }, async (request, reply) => {
    const parsed = tileParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 404, 'MAP_TILE_NOT_FOUND', 'Map tile not found.');
    }
    const [xRaw, yRaw] = parsed.data.xy.split('_');
    try {
      const tile = app.mapPacks.readTile({
        mapId: parsed.data.mapId,
        layer: parsed.data.layer,
        z: parsed.data.z,
        x: Number(xRaw),
        y: Number(yRaw),
      });
      return reply
        .header('Content-Type', 'image/webp')
        .header('Cache-Control', 'private, max-age=86400')
        .status(200)
        .send(tile);
    } catch (err) {
      return handleError(reply, err);
    }
  });
}

/** Per-server world tactical & loot spatial routes mounted at `/api/v1/servers`. */
export async function registerServerWorldRoutes(app: FastifyInstance) {
  const guard = [app.authenticate, requireAdmin];

  app.get('/:id/world/tactical', { onRequest: guard }, async (request, reply) => {
    const parsed = serverIdParamSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 400, 'VALIDATION_FAILED', 'Invalid server id.');
    }
    try {
      const result = app.worldTactical.getServerTacticalState(parsed.data.id);
      return reply.status(200).send(result);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get('/:id/world/loot', { onRequest: guard }, async (request, reply) => {
    const parsed = serverIdParamSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 400, 'VALIDATION_FAILED', 'Invalid server id.');
    }
    try {
      const result = app.worldLoot.getServerLootData(parsed.data.id);
      return reply.status(200).send(result);
    } catch (err) {
      return handleError(reply, err);
    }
  });
}
