import type { FastifyPluginAsync, FastifyReply } from 'fastify';

import {
  serverModuleSchema,
  serverModulesResponseSchema,
  updateServerModuleSchema,
} from '@aegis/api-contracts';

import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

export function sendModuleUnavailable(reply: FastifyReply) {
  return sendApiError(reply, 404, 'MODULE_UNAVAILABLE', 'This module is not available.');
}

export const registerServerModulesRoutes: FastifyPluginAsync = async fastify => {
  // GET /api/v1/servers/:id/modules - State of every module in the build (DSM-00394)
  fastify.get<{ Params: { id: string } }>(
    '/:id/modules',
    { onRequest: [fastify.authenticate] },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return reply;
      return reply.send(
        serverModulesResponseSchema.parse({ modules: fastify.moduleState.list(server) }),
      );
    },
  );

  // PUT /api/v1/servers/:id/modules/:moduleId - Set Auto, On or Off (DSM-00394)
  fastify.put<{ Params: { id: string; moduleId: string } }>(
    '/:id/modules/:moduleId',
    { onRequest: [fastify.authenticate], config: { audit: 'moduleEnable' } },
    async (request, reply) => {
      const server = resolveServerByIdOrSendError(fastify, request.params, reply);
      if (!server) return reply;
      const { moduleId } = request.params;
      if (!fastify.moduleState.has(moduleId)) return sendModuleUnavailable(reply);
      const dto = parseOrSend(reply, updateServerModuleSchema, request.body);
      if (!dto) return reply;
      const action = { auto: 'moduleAuto', on: 'moduleEnable', off: 'moduleDisable' } as const;
      request.auditNote = { action: action[dto.state], target: moduleId };
      return reply.send(
        serverModuleSchema.parse(fastify.moduleState.set(server, moduleId, dto.state)),
      );
    },
  );
};
