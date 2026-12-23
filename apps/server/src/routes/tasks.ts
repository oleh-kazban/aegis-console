import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../app/role-guards';
import { sendApiError } from '../utils/api-error';

export const registerTaskRoutes: FastifyPluginAsync = async fastify => {
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (_request, reply) => {
    return reply.send({ tasks: fastify.taskRegistry.list() });
  });

  fastify.post<{ Params: { taskId: string } }>(
    '/:taskId/cancel',
    { onRequest: [fastify.authenticate, requireAdmin] },
    async (request, reply) => {
      const cancelled = fastify.taskRegistry.cancel(request.params.taskId);
      if (!cancelled) {
        return sendApiError(
          reply,
          404,
          'VALIDATION_FAILED',
          'Task not found or is no longer running.',
        );
      }
      return reply.send({ success: true });
    },
  );
};
