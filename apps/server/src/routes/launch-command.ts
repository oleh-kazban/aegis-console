import type { FastifyPluginAsync } from 'fastify';

import { CONFIG_FILE_KIND } from '@aegis/api-contracts';

import { requireAdmin } from '../app/role-guards';
import { ConfigEditLockService } from '../services/server/config-edit-lock.service';
import { buildLaunchCommandPreview } from '../services/server/launch-command.service';

import { resolveServerByIdOrSendError } from './servers';

export const registerLaunchCommandRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/launch-command - Non-mutating compiled launch command preview (DSM-00125)
  fastify.get<{ Params: { id: string } }>(
    '/:id/launch-command',
    {
      onRequest: [fastify.authenticate, requireAdmin],
    },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return;
      const { id } = server;

      // Start readiness for the UI (DSM-00169): an active serverDZ.cfg edit lock blocks starting.
      const lock = new ConfigEditLockService(fastify.db, fastify.sqlite).getActive(
        id,
        CONFIG_FILE_KIND.SERVER_DZ,
      );
      return reply.send({
        ...buildLaunchCommandPreview(server, fastify.modService.list(id)),
        editLock: lock
          ? { holderName: lock.holderName, acquiredAt: lock.acquiredAt.toISOString() }
          : null,
      });
    },
  );
};
