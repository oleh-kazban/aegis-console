import type { FastifyReply } from 'fastify';
import { z } from 'zod';

import {
  type ModuleRoutes,
  requireAdmin,
  sendApiError,
  ServiceError,
} from '@aegis/module-api/server';

import { MAP_LAYER_ID_REGEX, MAP_PACK_ID_REGEX } from '../contracts';

import { MapPackService } from './map-pack.service';
import { WorldLootService } from './world-loot.service';
import { WorldTacticalService } from './world-tactical.service';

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

function handleError(reply: FastifyReply, err: unknown) {
  if (err instanceof ServiceError) {
    return sendApiError(reply, err.statusCode, err.errorCode, {
      message: err.message,
      params: err.params,
    });
  }
  throw err;
}

/** Map pack management & tile serving routes mounted at `/api/v1/modules/world`. */
export const appRoutes: ModuleRoutes = async (app, { dataDir }) => {
  const mapPacks = new MapPackService(dataDir);

  app.addContentTypeParser(
    ['application/zip', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_MAP_PACK_ZIP_BYTES },
    (_req, body, done) => {
      done(null, body);
    },
  );

  app.get('/maps', { onRequest: requireAdmin }, async (_request, reply) => {
    const maps = mapPacks.listPacks();
    return reply.status(200).send({ maps });
  });

  app.post(
    '/maps/import',
    { onRequest: requireAdmin, bodyLimit: MAX_MAP_PACK_ZIP_BYTES },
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
        const imported = mapPacks.importPackZip(body);
        return reply.status(201).send(imported);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.delete('/maps/:mapId', { onRequest: requireAdmin }, async (request, reply) => {
    const parsed = mapIdParamSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 404, 'MAP_PACK_NOT_FOUND', 'Map pack was not found.');
    }
    try {
      mapPacks.deletePack(parsed.data.mapId);
      return reply.status(204).send();
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get('/maps/:mapId/landmarks', { onRequest: requireAdmin }, async (request, reply) => {
    const parsed = mapIdParamSchema.safeParse(request.params);
    if (!parsed.success) {
      return sendApiError(reply, 404, 'MAP_PACK_NOT_FOUND', 'Map pack was not found.');
    }
    try {
      const landmarks = mapPacks.getLandmarks(parsed.data.mapId);
      return reply.status(200).send({ mapId: parsed.data.mapId, landmarks });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get(
    '/maps/:mapId/tiles/:layer/:z/:xy',
    { onRequest: requireAdmin },
    async (request, reply) => {
      const parsed = tileParamsSchema.safeParse(request.params);
      if (!parsed.success) {
        return sendApiError(reply, 404, 'MAP_TILE_NOT_FOUND', 'Map tile not found.');
      }
      const [xRaw, yRaw] = parsed.data.xy.split('_');
      try {
        const tile = mapPacks.readTile({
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
    },
  );
};

/** Per-server tactical & loot routes mounted at `/api/v1/servers/:id/modules/world`. */
export const routes: ModuleRoutes = async (app, { db, dataDir, inactiveMapLayerIds }) => {
  const mapPacks = new MapPackService(dataDir);
  const tactical = new WorldTacticalService(db, mapPacks, { inactiveMapLayerIds });
  const loot = new WorldLootService(db, mapPacks);

  app.get('/tactical', { onRequest: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const result = tactical.getServerTacticalState(id);
      return reply.status(200).send(result);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get('/loot', { onRequest: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const result = loot.getServerLootData(id);
      return reply.status(200).send(result);
    } catch (err) {
      return handleError(reply, err);
    }
  });
};
