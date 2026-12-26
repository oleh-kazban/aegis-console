import { and, eq } from 'drizzle-orm';

import type { ModuleState, ServerModuleDto } from '@aegis/api-contracts';
import { type DsmDatabase, type Server, serverMods, serverModuleSettings } from '@aegis/database';
import type { ModuleManifest } from '@aegis/module-api';

import { detectModules } from './module-detection';

type ModuleServer = Pick<Server, 'id' | 'installPath'>;

function isOn(state: ModuleState, detected: boolean): boolean {
  return state === 'on' || (state === 'auto' && detected);
}

/** Per-server module state. Nothing is cached: mods and state apply to the next request. */
export class ModuleStateService {
  constructor(
    private readonly db: DsmDatabase,
    private readonly manifests: readonly ModuleManifest[],
  ) {}

  has(moduleId: string): boolean {
    return this.manifests.some(manifest => manifest.id === moduleId);
  }

  list(server: ModuleServer): ServerModuleDto[] {
    const states = this.states(server.id);
    const detected = this.detect(server, this.manifests);
    return this.manifests.map(({ id }) => {
      const state = states.get(id) ?? 'auto';
      return { id, state, detected: detected.has(id), active: isOn(state, detected.has(id)) };
    });
  }

  /** `null` when the module is not in the build; nothing is stored then. */
  set(server: ModuleServer, moduleId: string, state: ModuleState): ServerModuleDto | null {
    if (!this.has(moduleId)) return null;
    if (state === 'auto') {
      this.db
        .delete(serverModuleSettings)
        .where(
          and(
            eq(serverModuleSettings.serverId, server.id),
            eq(serverModuleSettings.moduleId, moduleId),
          ),
        )
        .run();
    } else {
      this.db
        .insert(serverModuleSettings)
        .values({ serverId: server.id, moduleId, state })
        .onConflictDoUpdate({
          target: [serverModuleSettings.serverId, serverModuleSettings.moduleId],
          set: { state },
        })
        .run();
    }
    return this.list(server).find(module => module.id === moduleId) ?? null;
  }

  isActive(server: ModuleServer, moduleId: string): boolean {
    const manifest = this.manifests.find(item => item.id === moduleId);
    return manifest !== undefined && this.activeIds(server, [manifest]).has(moduleId);
  }

  inactiveMapLayerIds(server: ModuleServer): Set<string> {
    const owners = this.manifests.filter(manifest => manifest.mapLayerIds.length > 0);
    const active = this.activeIds(server, owners);
    return new Set(
      owners.filter(manifest => !active.has(manifest.id)).flatMap(manifest => manifest.mapLayerIds),
    );
  }

  /** Detects only for modules in Auto, so On and Off read no disk. */
  private activeIds(server: ModuleServer, manifests: readonly ModuleManifest[]): Set<string> {
    const states = this.states(server.id);
    const detected = this.detect(
      server,
      manifests.filter(manifest => !states.has(manifest.id)),
    );
    return new Set(
      manifests
        .filter(({ id }) => isOn(states.get(id) ?? 'auto', detected.has(id)))
        .map(({ id }) => id),
    );
  }

  private states(serverId: string): Map<string, ModuleState> {
    const rows = this.db
      .select()
      .from(serverModuleSettings)
      .where(eq(serverModuleSettings.serverId, serverId))
      .all();
    return new Map(rows.map(row => [row.moduleId, row.state]));
  }

  private detect(server: ModuleServer, manifests: readonly ModuleManifest[]): Set<string> {
    if (manifests.length === 0) return new Set();
    const mods = this.db.select().from(serverMods).where(eq(serverMods.serverId, server.id)).all();
    return detectModules(server.installPath, mods, manifests);
  }
}
