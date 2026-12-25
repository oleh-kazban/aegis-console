import type { FastifyPluginAsync } from 'fastify';

import type { DsmDatabase, Server } from '@aegis/database';

/** What core hands a module's `routes` and `appRoutes` plugins as their options. */
export type ModuleContext = {
  db: DsmDatabase;
  /** The module's own data folder, absolute. The module creates it on its first write. */
  dataDir: string;
  inactiveMapLayerIds(server: Pick<Server, 'id' | 'installPath'>): Set<string>;
};

export type ModuleRoutes = FastifyPluginAsync<ModuleContext>;
