import type { FastifyInstance, onRequestAsyncHookHandler } from 'fastify';
import path from 'node:path';

import type { ModuleManifest } from '@aegis/module-api';

import type { ModuleContext, ModuleRoutes } from '../module-api/context';
import { sendModuleUnavailable } from '../routes/server-modules';
import { resolveServerByIdOrSendError } from '../routes/servers';

export type BuiltModule = { manifest: ModuleManifest; part?: object };

const DATA_FOLDER_NAME = /^[a-z0-9-]+$/;
const CORE_DATA_FOLDERS = new Set(['database', 'backups', 'archives', 'steamcmd', 'modules']);

/**
 * Registers each module's `routes` (one server) and `appRoutes` (appliance) plugins under their own
 * prefixes. The wrapper's hooks run before anything the module adds, so a module cannot skip
 * authentication or the active check.
 */
export function registerModuleRoutes(app: FastifyInstance, entries: readonly BuiltModule[]): void {
  const namedFolders = new Set<string>();
  for (const { manifest, part } of entries) {
    if (!part) continue;
    const { routes, appRoutes } = part as { routes?: unknown; appRoutes?: unknown };
    const exported = [routes, appRoutes].filter(plugin => plugin !== undefined);
    if (exported.length === 0 || exported.some(plugin => typeof plugin !== 'function')) {
      throw new Error(
        `Module "${manifest.id}" has a server part without a "routes" or "appRoutes" plugin.`,
      );
    }
    const context: ModuleContext = {
      db: app.db,
      dataDir: moduleDataDir(app.dataPaths.dataDir, manifest, namedFolders),
      inactiveMapLayerIds: server => app.moduleState.inactiveMapLayerIds(server),
    };

    if (routes) {
      const activeOnServer: onRequestAsyncHookHandler = async (request, reply) => {
        const server = resolveServerByIdOrSendError(app, request.params, reply);
        if (!server) return reply;
        if (!app.moduleState.isActive(server, manifest.id)) return sendModuleUnavailable(reply);
        return undefined;
      };
      registerScope(app, {
        id: manifest.id,
        prefix: `/api/v1/servers/:id/modules/${manifest.id}`,
        plugin: routes as ModuleRoutes,
        context,
        guard: activeOnServer,
      });
    }
    if (appRoutes) {
      registerScope(app, {
        id: manifest.id,
        prefix: `/api/v1/modules/${manifest.id}`,
        plugin: appRoutes as ModuleRoutes,
        context,
      });
    }
  }
}

function moduleDataDir(dataDir: string, manifest: ModuleManifest, named: Set<string>): string {
  const { id, dataFolder } = manifest;
  if (dataFolder === undefined) return path.resolve(dataDir, 'modules', id);
  if (
    !DATA_FOLDER_NAME.test(dataFolder) ||
    CORE_DATA_FOLDERS.has(dataFolder) ||
    named.has(dataFolder)
  ) {
    throw new Error(`Module "${id}" cannot use the data folder "${dataFolder}".`);
  }
  named.add(dataFolder);
  return path.resolve(dataDir, dataFolder);
}

type ModuleScope = {
  id: string;
  prefix: string;
  plugin: ModuleRoutes;
  context: ModuleContext;
  guard?: onRequestAsyncHookHandler;
};

function registerScope(app: FastifyInstance, module: ModuleScope): void {
  const { id, prefix, plugin, context, guard } = module;
  app.register(
    async scope => {
      scope.addHook('onRequest', app.authenticate);
      if (guard) scope.addHook('onRequest', guard);
      // The module root stays free: `modules/:moduleId` is the core's state PUT.
      scope.addHook('onRoute', route => {
        const { url } = route;
        if (!url.startsWith(`${prefix}/`) || url.length <= prefix.length + 1 || url.includes('?')) {
          throw new Error(`Module "${id}" cannot register the route "${url}".`);
        }
      });
      await scope.register(plugin, context);
    },
    { prefix },
  );
}
