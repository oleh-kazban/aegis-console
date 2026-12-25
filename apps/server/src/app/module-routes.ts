import type { FastifyInstance, FastifyPluginAsync } from 'fastify';

import type { ModuleManifest } from '@aegis/module-api';

import { sendModuleUnavailable } from '../routes/server-modules';
import { resolveServerByIdOrSendError } from '../routes/servers';

export type BuiltModule = { manifest: ModuleManifest; part?: object };

/**
 * Registers each module's `routes` plugin under its own prefix. The wrapper's hooks run before
 * anything the module adds, so a module cannot skip authentication or the active check.
 */
export function registerModuleRoutes(app: FastifyInstance, entries: readonly BuiltModule[]): void {
  for (const { manifest, part } of entries) {
    if (!part) continue;
    const { routes } = part as { routes?: FastifyPluginAsync };
    if (typeof routes !== 'function') {
      throw new Error(`Module "${manifest.id}" has a server part without a "routes" plugin.`);
    }
    const prefix = `/api/v1/servers/:id/modules/${manifest.id}`;

    app.register(
      async scope => {
        scope.addHook('onRequest', app.authenticate);
        scope.addHook('onRequest', async (request, reply) => {
          const server = resolveServerByIdOrSendError(app, request.params, reply);
          if (!server) return reply;
          if (!app.moduleState.isActive(server, manifest.id)) return sendModuleUnavailable(reply);
          return undefined;
        });
        // The module root stays free: `modules/:moduleId` is the core's state PUT.
        scope.addHook('onRoute', route => {
          const { url } = route;
          if (
            !url.startsWith(`${prefix}/`) ||
            url.length <= prefix.length + 1 ||
            url.includes('?')
          ) {
            throw new Error(`Module "${manifest.id}" cannot register the route "${url}".`);
          }
        });
        await scope.register(routes);
      },
      { prefix },
    );
  }
}
