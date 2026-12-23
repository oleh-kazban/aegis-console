import { and, asc, eq, ne } from 'drizzle-orm';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { z } from 'zod';

import {
  type addServerModSchema,
  type batchAddServerModsSchema,
  type importServerModsSchema,
  isServerActiveStatus,
  MOD_IMPORT_MODE,
  MOD_LOAD_TARGET,
  MOD_SOURCE_TYPE,
  type ModLoadTarget,
  type ModPresetDto,
  type ModPresetItemDto,
  type ServerModDto,
  type ServerModsListResponseDto,
  type updateServerModSchema,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  type DsmDatabase,
  type Server,
  type ServerMod,
  serverMods,
  servers,
  steamSettings,
} from '@aegis/database';

import { ServiceError } from '../service-error';
import {
  type PublishedFileMetadata,
  SteamWorkshopError,
  type SteamWorkshopService,
  steamWorkshopService,
  suggestModFolderName,
} from '../steam/steam-workshop.service';

import { type ModDiskMetadata, toModsListPayload, toServerModDto } from './mod.mapper';
import {
  deduplicatePresetItems,
  type HydratedImportItem,
  planReplaceLoadOrder,
  type PresetImportItem,
  resolveUniqueBatchFolder,
} from './mod-import-plan';
import { ModKeyService } from './mod-key.service';
import {
  probeModInstallStatus,
  unlinkServerMod,
  workshopItemContentPath,
} from './mod-link.service';
import { isPathContainedWithin, safeRealpath } from './server-path-safety';

type AddServerModInput = z.output<typeof addServerModSchema>;
type BatchAddServerModsInput = z.output<typeof batchAddServerModsSchema>;
type ImportServerModsInput = z.output<typeof importServerModsSchema>;
type UpdateServerModInput = z.output<typeof updateServerModSchema>;

export type ServerModsBatchResult = ServerModsListResponseDto & {
  added: ServerModDto[];
  skippedCount: number;
};

export type ServerModsImportResult = ServerModsBatchResult & { removedCount: number };

export interface ModServiceDeps {
  db: DsmDatabase;
  sqlite: DatabaseInstance['sqlite'];
  workshop?: Pick<SteamWorkshopService, 'fetchPublishedFileMetadataMap'>;
  isWorkshopIdInUse?: (workshopId: string) => boolean;
}

interface NewWorkshopModInput {
  workshopId: string;
  name: string;
  requestedFolder: string;
  loadTarget: ModLoadTarget;
  sizeBytes: number | null;
  remoteUpdatedAt: Date | null;
  enabled: boolean;
  markInstalled: boolean;
}

interface ModWriteContext {
  serverId: string;
  /** The server's mods before the write, ordered by load order. */
  existingMods: ServerMod[];
  now: Date;
}

interface ImportExecutionContext extends ModWriteContext {
  hydratedItems: HydratedImportItem[];
}

function buildNewWorkshopModRow(
  input: NewWorkshopModInput,
  placement: { serverId: string; folderName: string; loadOrder: number; now: Date },
): ServerMod {
  const { serverId, folderName, loadOrder, now } = placement;
  return {
    id: crypto.randomUUID(),
    serverId,
    sourceType: MOD_SOURCE_TYPE.WORKSHOP,
    loadTarget: input.loadTarget,
    workshopId: input.workshopId,
    folderName,
    name: input.name,
    sizeBytes: input.sizeBytes,
    remoteUpdatedAt: input.remoteUpdatedAt,
    remoteCheckedAt: input.remoteUpdatedAt ? now : null,
    syncedWorkshopUpdatedAt: input.markInstalled ? (input.remoteUpdatedAt ?? now) : null,
    lastSyncedAt: input.markInstalled ? now : null,
    enabled: input.enabled,
    loadOrder,
    createdAt: now,
    updatedAt: now,
  };
}

function toNewWorkshopModInput(item: HydratedImportItem): NewWorkshopModInput {
  return {
    workshopId: item.workshopId,
    name: item.name,
    requestedFolder: item.suggestedFolder,
    loadTarget: item.loadTarget,
    sizeBytes: item.metadata?.sizeBytes ?? null,
    remoteUpdatedAt: item.metadata?.remoteUpdatedAt ?? null,
    enabled: true,
    markInstalled: false,
  };
}

function folderInUseError(folderName: string, message: string, fieldMessage: string): ServiceError {
  return new ServiceError(409, 'MOD_ALREADY_INSTALLED', message, {
    params: { identifier: folderName },
    fieldErrors: { folderName: { code: 'MOD_ALREADY_INSTALLED', message: fieldMessage } },
  });
}

export class ModService {
  private readonly keyService: ModKeyService;

  constructor(private readonly deps: ModServiceDeps) {
    this.keyService = new ModKeyService(deps.db);
  }

  list(serverId: string): ServerMod[] {
    return this.deps.db
      .select()
      .from(serverMods)
      .where(eq(serverMods.serverId, serverId))
      .orderBy(asc(serverMods.loadOrder))
      .all();
  }

  findInServer(serverId: string, modId: string): ServerMod | undefined {
    return this.deps.db
      .select()
      .from(serverMods)
      .where(and(eq(serverMods.id, modId), eq(serverMods.serverId, serverId)))
      .get();
  }

  assertConfigUnlocked(server: Server): void {
    if (isServerActiveStatus(server.status)) {
      throw new ServiceError(
        409,
        'SERVER_RUNNING_CONFIG_LOCKED',
        'Cannot modify server mods while the server process is active.',
        { params: { id: server.id, name: server.name, status: server.status } },
      );
    }
  }

  getList(serverId: string): ServerModsListResponseDto {
    const rows = this.list(serverId);
    const server = this.deps.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server) {
      return toModsListPayload(rows);
    }

    const trackedKeyMap = this.keyService.getTrackedKeyMapForServer(serverId);
    const otherServerWorkshopRows = this.deps.db
      .select({ workshopId: serverMods.workshopId })
      .from(serverMods)
      .where(ne(serverMods.serverId, serverId))
      .all();
    const sharedWorkshopIds = new Set(
      otherServerWorkshopRows.map(r => r.workshopId).filter((id): id is string => Boolean(id)),
    );

    const diskByModId = new Map<string, ModDiskMetadata>();
    for (const row of rows) {
      const installStatus = probeModInstallStatus({
        installPath: server.installPath,
        folderName: row.folderName,
        enabled: row.enabled,
        loadTarget: row.loadTarget,
        trackedKeyNames: trackedKeyMap.get(row.id),
        workshop: row.sourceType === MOD_SOURCE_TYPE.WORKSHOP,
      });
      const canDeleteWorkshopCache =
        row.sourceType === MOD_SOURCE_TYPE.WORKSHOP &&
        Boolean(row.workshopId) &&
        !sharedWorkshopIds.has(row.workshopId as string);
      diskByModId.set(row.id, { installStatus, canDeleteWorkshopCache });
    }

    return toModsListPayload(rows, diskByModId);
  }

  exportPreset(serverId: string, includeDisabled: boolean): ModPresetDto {
    const allMods = this.list(serverId);

    // Local mods (sourceType === 'local') are strictly omitted
    const workshopMods = allMods.filter(
      (m): m is typeof m & { workshopId: string } =>
        m.sourceType === MOD_SOURCE_TYPE.WORKSHOP && Boolean(m.workshopId),
    );

    // Filter disabled mods unless includeDisabled is true
    const eligibleMods = includeDisabled ? workshopMods : workshopMods.filter(m => m.enabled);

    const steamWsMods: ModPresetItemDto[] = [];
    const steamWsServerMods: ModPresetItemDto[] = [];

    for (const mod of eligibleMods) {
      const item: ModPresetItemDto = {
        workshopId: mod.workshopId,
        name: mod.name,
      };
      if (mod.loadTarget === MOD_LOAD_TARGET.SERVER_ONLY) {
        steamWsServerMods.push(item);
      } else {
        steamWsMods.push(item);
      }
    }

    return { steamWsMods, steamWsServerMods };
  }

  add(server: Server, data: AddServerModInput): ServerMod {
    const existingMods = this.list(server.id);

    if (
      data.sourceType === MOD_SOURCE_TYPE.WORKSHOP &&
      existingMods.some(m => m.workshopId === data.workshopId)
    ) {
      throw new ServiceError(
        409,
        'MOD_ALREADY_INSTALLED',
        `Workshop mod ${data.workshopId} is already installed on this server.`,
        {
          params: { identifier: data.workshopId },
          fieldErrors: {
            workshopId: {
              code: 'MOD_ALREADY_INSTALLED',
              message: `Workshop mod ${data.workshopId} is already installed on this server.`,
            },
          },
        },
      );
    }

    const folderName = (data.folderName ?? '').trim();
    if (
      folderName !== '' &&
      existingMods.some(m => m.folderName.toLowerCase() === folderName.toLowerCase())
    ) {
      throw folderInUseError(
        folderName,
        `A mod with folder name "${folderName}" already exists on this server.`,
        `Folder name "${folderName}" is already in use on this server.`,
      );
    }

    const now = new Date();
    const nextOrder =
      existingMods.length > 0 ? Math.max(...existingMods.map(m => m.loadOrder)) + 1 : 0;

    const remoteUpdatedAt =
      data.sourceType === MOD_SOURCE_TYPE.WORKSHOP && data.remoteUpdatedAt
        ? new Date(data.remoteUpdatedAt)
        : null;
    const markInstalled = data.sourceType === MOD_SOURCE_TYPE.WORKSHOP && data.markAsInstalled;

    return this.deps.db
      .insert(serverMods)
      .values({
        id: crypto.randomUUID(),
        serverId: server.id,
        sourceType: data.sourceType,
        loadTarget: data.loadTarget,
        workshopId: data.sourceType === MOD_SOURCE_TYPE.WORKSHOP ? data.workshopId : null,
        folderName,
        name: data.name,
        sizeBytes: data.sourceType === MOD_SOURCE_TYPE.WORKSHOP ? (data.sizeBytes ?? null) : null,
        remoteUpdatedAt,
        remoteCheckedAt: remoteUpdatedAt ? now : null,
        syncedWorkshopUpdatedAt: markInstalled ? (remoteUpdatedAt ?? now) : null,
        lastSyncedAt: markInstalled ? now : null,
        enabled: data.enabled,
        loadOrder: nextOrder,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
  }

  addBatch(server: Server, data: BatchAddServerModsInput): ServerModsBatchResult {
    const runBatch = this.deps.sqlite.transaction(() => {
      const existingMods = this.list(server.id);
      const inputs: NewWorkshopModInput[] = data.mods.map(item => ({
        workshopId: item.workshopId,
        name: item.name,
        requestedFolder: item.folderName ?? '',
        loadTarget: item.loadTarget,
        sizeBytes: item.sizeBytes ?? null,
        remoteUpdatedAt: item.remoteUpdatedAt ? new Date(item.remoteUpdatedAt) : null,
        enabled: item.enabled,
        markInstalled: item.markAsInstalled ?? data.markAsInstalled ?? false,
      }));
      const { addedRows, skippedCount } = this.appendWorkshopMods(
        { serverId: server.id, existingMods, now: new Date() },
        inputs,
      );

      return {
        added: addedRows.map(row => toServerModDto(row)),
        skippedCount,
        ...toModsListPayload(this.list(server.id)),
      };
    });

    return runBatch();
  }

  async importPreset(server: Server, data: ImportServerModsInput): Promise<ServerModsImportResult> {
    const { preset, mode } = data;
    const { presetItems, duplicateCount } = deduplicatePresetItems(preset);
    const hydratedItems = await this.hydratePresetItems(presetItems);

    const runImport = this.deps.sqlite.transaction(() => {
      // The Steam lookup above can take seconds; the server may have started (or been deleted)
      // meanwhile, so the config lock is checked again inside the transaction.
      const currentServer = this.deps.db
        .select()
        .from(servers)
        .where(eq(servers.id, server.id))
        .get();
      if (!currentServer) {
        throw new ServiceError(404, 'SERVER_NOT_FOUND', `Server with ID '${server.id}' not found`, {
          params: { id: server.id },
        });
      }
      this.assertConfigUnlocked(currentServer);

      const existingMods = this.list(server.id);
      const now = new Date();

      let addedRows: ServerMod[];
      let skippedCount = duplicateCount;
      let removedCount = 0;
      if (mode === MOD_IMPORT_MODE.REPLACE) {
        ({ addedRows, removedCount } = this.executeReplaceImport({
          serverId: server.id,
          hydratedItems,
          existingMods,
          now,
        }));
      } else {
        const merged = this.appendWorkshopMods(
          { serverId: server.id, existingMods, now },
          hydratedItems.map(toNewWorkshopModInput),
        );
        addedRows = merged.addedRows;
        skippedCount += merged.skippedCount;
      }

      return {
        added: addedRows.map(row => toServerModDto(row)),
        skippedCount,
        removedCount,
        ...toModsListPayload(this.list(server.id)),
      };
    });

    return runImport();
  }

  private assertWorkshopNotInUse(mod: ServerMod, action: string): void {
    if (
      mod.sourceType === MOD_SOURCE_TYPE.WORKSHOP &&
      mod.workshopId &&
      this.deps.isWorkshopIdInUse?.(mod.workshopId)
    ) {
      throw new ServiceError(
        409,
        'TASK_CONCURRENCY_CONFLICT',
        `A SteamCMD task is using this Workshop item. Wait for it to finish before ${action}.`,
      );
    }
  }

  update(server: Server, mod: ServerMod, data: UpdateServerModInput): ServerMod {
    if (data.enabled !== undefined && data.enabled !== mod.enabled) {
      this.assertWorkshopNotInUse(mod, 'enabling or disabling it');
    }
    const nextFolderName = data.folderName !== undefined ? data.folderName.trim() : mod.folderName;

    if (data.folderName !== undefined) {
      const siblingMods = this.list(server.id);
      const collision = siblingMods.some(
        m => m.id !== mod.id && m.folderName.trim().toLowerCase() === nextFolderName.toLowerCase(),
      );
      if (collision) {
        const message = `Folder name "${nextFolderName}" is already in use on this server.`;
        throw folderInUseError(nextFolderName, message, message);
      }
    }

    const now = new Date();
    let syncedWorkshopUpdatedAt = mod.syncedWorkshopUpdatedAt;
    let lastSyncedAt = mod.lastSyncedAt;

    if (data.markSynced && mod.sourceType === MOD_SOURCE_TYPE.WORKSHOP) {
      syncedWorkshopUpdatedAt = mod.remoteUpdatedAt ?? now;
      lastSyncedAt = now;
    }

    const updated = this.deps.db
      .update(serverMods)
      .set({
        name: data.name ?? mod.name,
        folderName: nextFolderName,
        loadTarget: data.loadTarget ?? mod.loadTarget,
        enabled: data.enabled ?? mod.enabled,
        syncedWorkshopUpdatedAt,
        lastSyncedAt,
        updatedAt: now,
      })
      .where(and(eq(serverMods.id, mod.id), eq(serverMods.serverId, server.id)))
      .returning()
      .get();

    if (data.enabled === true && !mod.enabled) {
      this.keyService.syncModKeys(server, updated);
    } else if (data.enabled === false && mod.enabled) {
      this.keyService.removeModKeys(server, mod.id);
    }

    return updated;
  }

  remove(server: Server, mod: ServerMod, options: { deleteCache?: boolean } = {}): void {
    this.assertWorkshopNotInUse(mod, 'removing it');
    this.keyService.removeModKeys(server, mod.id);
    unlinkServerMod(server.installPath, mod.folderName);

    const executeDelete = this.deps.sqlite.transaction(() => {
      this.deps.db
        .delete(serverMods)
        .where(and(eq(serverMods.id, mod.id), eq(serverMods.serverId, server.id)))
        .run();

      const remaining = this.list(server.id);
      const now = new Date();
      remaining.forEach((row, index) => {
        if (row.loadOrder !== index) {
          this.deps.db
            .update(serverMods)
            .set({ loadOrder: index, updatedAt: now })
            .where(eq(serverMods.id, row.id))
            .run();
        }
      });
    });

    executeDelete();

    if (options.deleteCache && mod.sourceType === MOD_SOURCE_TYPE.WORKSHOP && mod.workshopId) {
      this.purgeWorkshopCacheIfUnreferenced(mod.workshopId);
    }
  }

  private purgeWorkshopCacheIfUnreferenced(workshopId: string): void {
    const stillReferenced = this.deps.db
      .select({ id: serverMods.id })
      .from(serverMods)
      .where(eq(serverMods.workshopId, workshopId))
      .all();
    if (stillReferenced.length > 0) {
      return;
    }

    const steamRow = this.deps.db
      .select()
      .from(steamSettings)
      .where(eq(steamSettings.id, 'default'))
      .get();
    const workshopRoot = steamRow?.steamWorkshopPath?.trim();
    if (!workshopRoot) return;

    const workshopRootReal = safeRealpath(workshopRoot);
    if (!workshopRootReal) return;

    const itemDir = workshopItemContentPath(
      workshopRootReal,
      steamRow?.workshopAppId ?? 221100,
      workshopId,
    );
    if (!isPathContainedWithin(itemDir, workshopRootReal, process.platform, false)) {
      return;
    }
    try {
      // Refuse links anywhere between the root and the item dir: rmSync would follow them out of the root.
      let current = workshopRootReal;
      for (const segment of path.relative(workshopRootReal, itemDir).split(path.sep)) {
        current = path.join(current, segment);
        if (fs.lstatSync(current).isSymbolicLink()) return;
      }
      const itemDirReal = safeRealpath(itemDir);
      /* v8 ignore if -- @preserve: unreachable, every link segment was rejected above so realpath equals itemDir; only a delete race hits the null case */
      if (
        !itemDirReal ||
        !isPathContainedWithin(itemDirReal, workshopRootReal, process.platform, false)
      ) {
        return;
      }
      fs.rmSync(itemDir, { recursive: true, force: true });
    } catch {
      // Cache removal is best-effort once DB and link are already cleaned up.
    }
  }

  reorder(server: Server, modIds: string[]): ServerModsListResponseDto {
    const existingMods = this.list(server.id);
    const existingIdSet = new Set(existingMods.map(m => m.id));
    const requestedIdSet = new Set(modIds);

    const isExactPermutation =
      modIds.length === existingMods.length &&
      requestedIdSet.size === modIds.length &&
      modIds.every(id => existingIdSet.has(id));

    if (!isExactPermutation) {
      throw new ServiceError(
        400,
        'MOD_REORDER_INVALID',
        'Reorder payload must contain the exact set of mod IDs installed on this server without duplicates.',
      );
    }

    const executeReorder = this.deps.sqlite.transaction(() => {
      const now = new Date();
      modIds.forEach((modId, index) => {
        this.deps.db
          .update(serverMods)
          .set({ loadOrder: index, updatedAt: now })
          .where(and(eq(serverMods.id, modId), eq(serverMods.serverId, server.id)))
          .run();
      });
    });

    executeReorder();
    return this.getList(server.id);
  }

  async checkUpdates(server: Server): Promise<ServerModsListResponseDto> {
    const existingMods = this.list(server.id);
    const workshopMods = existingMods.filter(
      m => m.sourceType === MOD_SOURCE_TYPE.WORKSHOP && Boolean(m.workshopId),
    );

    if (workshopMods.length > 0) {
      const workshopIds = workshopMods
        .map(m => m.workshopId)
        .filter((id): id is string => Boolean(id));

      const metadataMap = await this.fetchWorkshopMetadata(workshopIds);
      this.applyWorkshopMetadata(workshopMods, metadataMap);
    }

    return this.getList(server.id);
  }

  private async fetchWorkshopMetadata(
    workshopIds: string[],
  ): Promise<Map<string, PublishedFileMetadata>> {
    try {
      return await this.workshop().fetchPublishedFileMetadataMap(workshopIds);
    } catch (err) {
      if (err instanceof SteamWorkshopError) {
        throw new ServiceError(err.statusCode, err.errorCode, err.message, {
          params: err.params,
        });
      }
      throw err;
    }
  }

  private applyWorkshopMetadata(
    mods: ServerMod[],
    metadataMap: Map<string, PublishedFileMetadata>,
  ): void {
    this.deps.sqlite.transaction(() => {
      const now = new Date();
      for (const mod of mods) {
        const meta = mod.workshopId ? metadataMap.get(mod.workshopId) : undefined;
        if (!meta) continue;
        this.deps.db
          .update(serverMods)
          .set({
            sizeBytes: meta.sizeBytes ?? mod.sizeBytes,
            remoteUpdatedAt: meta.remoteUpdatedAt ?? mod.remoteUpdatedAt,
            remoteCheckedAt: now,
            updatedAt: now,
          })
          .where(eq(serverMods.id, mod.id))
          .run();
      }
    })();
  }

  /** Refreshes one Workshop mod from Steam before a manual "mark synced"; throws when Steam gives no data. */
  async refreshWorkshopMod(mod: ServerMod): Promise<ServerMod> {
    if (mod.sourceType !== MOD_SOURCE_TYPE.WORKSHOP || !mod.workshopId) return mod;
    const metadataMap = await this.fetchWorkshopMetadata([mod.workshopId]);
    if (!metadataMap.get(mod.workshopId)?.remoteUpdatedAt) {
      throw new ServiceError(
        502,
        'STEAM_WORKSHOP_API_ERROR',
        'Steam returned no data for this Workshop item, so it cannot be marked as synced.',
      );
    }
    this.applyWorkshopMetadata([mod], metadataMap);
    return this.deps.db.select().from(serverMods).where(eq(serverMods.id, mod.id)).get() ?? mod;
  }

  private workshop(): Pick<SteamWorkshopService, 'fetchPublishedFileMetadataMap'> {
    return this.deps.workshop ?? steamWorkshopService;
  }

  private async hydratePresetItems(presetItems: PresetImportItem[]): Promise<HydratedImportItem[]> {
    let metadataMap = new Map<string, PublishedFileMetadata>();
    if (presetItems.length > 0) {
      try {
        metadataMap = await this.workshop().fetchPublishedFileMetadataMap(
          presetItems.map(p => p.workshopId),
        );
      } catch {
        // Steam outage or timeout: fall back to the names and folders derived from the preset.
      }
    }

    return presetItems.map(item => {
      const metadata = metadataMap.get(item.workshopId);
      const name = metadata?.title || item.presetName;
      return {
        workshopId: item.workshopId,
        name,
        suggestedFolder: suggestModFolderName(name, item.workshopId),
        loadTarget: item.loadTarget,
        metadata,
      };
    });
  }

  /**
   * Appends Workshop mods after the last mod in the load order, skipping Workshop IDs that are
   * already on the server (or repeated in `inputs`). Shared by batch add and preset merge.
   * Must run inside a transaction.
   */
  private appendWorkshopMods(
    ctx: ModWriteContext,
    inputs: NewWorkshopModInput[],
  ): { addedRows: ServerMod[]; skippedCount: number } {
    const { serverId, existingMods, now } = ctx;
    const existingWorkshopIds = new Set(
      existingMods.map(m => m.workshopId).filter((id): id is string => Boolean(id)),
    );
    const existingFoldersLower = new Set(
      existingMods.map(m => m.folderName.trim().toLowerCase()).filter(Boolean),
    );

    let nextOrder =
      existingMods.length > 0 ? Math.max(...existingMods.map(m => m.loadOrder)) + 1 : 0;
    let skippedCount = 0;
    const addedRows: ServerMod[] = [];

    for (const input of inputs) {
      if (existingWorkshopIds.has(input.workshopId)) {
        skippedCount += 1;
        continue;
      }
      existingWorkshopIds.add(input.workshopId);

      const folderName = resolveUniqueBatchFolder(
        input.requestedFolder,
        input.workshopId,
        existingFoldersLower,
      );
      const row = buildNewWorkshopModRow(input, {
        serverId,
        folderName,
        loadOrder: nextOrder,
        now,
      });
      this.deps.db.insert(serverMods).values(row).run();
      addedRows.push(row);
      nextOrder += 1;
    }

    return { addedRows, skippedCount };
  }

  /**
   * Makes the server's Workshop mods match the preset. Mods already on the server are updated in
   * place, so their folder name, enabled flag and sync state survive; only mods missing from the
   * preset are deleted and only mods new to the server are inserted.
   */
  private executeReplaceImport(ctx: ImportExecutionContext): {
    addedRows: ServerMod[];
    removedCount: number;
  } {
    const { serverId, hydratedItems, existingMods, now } = ctx;
    const { db } = this.deps;
    const presetIds = new Set(hydratedItems.map(item => item.workshopId));

    const existingByWorkshopId = new Map<string, ServerMod>();
    const removedRows: ServerMod[] = [];
    for (const row of existingMods) {
      if (row.sourceType !== MOD_SOURCE_TYPE.WORKSHOP) continue;
      if (row.workshopId && presetIds.has(row.workshopId)) {
        existingByWorkshopId.set(row.workshopId, row);
      } else {
        removedRows.push(row);
      }
    }

    for (const row of removedRows) {
      db.delete(serverMods).where(eq(serverMods.id, row.id)).run();
    }

    const removedIds = new Set(removedRows.map(row => row.id));
    const existingFoldersLower = new Set(
      existingMods
        .filter(row => !removedIds.has(row.id))
        .map(row => row.folderName.trim().toLowerCase())
        .filter(Boolean),
    );

    const addedRows: ServerMod[] = [];
    planReplaceLoadOrder(existingMods, hydratedItems).forEach((slot, loadOrder) => {
      if (slot.kind === 'local') {
        if (slot.row.loadOrder !== loadOrder) {
          db.update(serverMods)
            .set({ loadOrder, updatedAt: now })
            .where(eq(serverMods.id, slot.row.id))
            .run();
        }
        return;
      }

      const { item } = slot;
      const kept = existingByWorkshopId.get(item.workshopId);
      if (!kept) {
        const input = toNewWorkshopModInput(item);
        const folderName = resolveUniqueBatchFolder(
          input.requestedFolder,
          input.workshopId,
          existingFoldersLower,
        );
        const row = buildNewWorkshopModRow(input, { serverId, folderName, loadOrder, now });
        db.insert(serverMods).values(row).run();
        addedRows.push(row);
        return;
      }

      const patch: Partial<ServerMod> = {};
      if (kept.loadOrder !== loadOrder) patch.loadOrder = loadOrder;
      if (kept.loadTarget !== item.loadTarget) patch.loadTarget = item.loadTarget;
      if (item.metadata) {
        patch.sizeBytes = item.metadata.sizeBytes;
        patch.remoteUpdatedAt = item.metadata.remoteUpdatedAt;
        patch.remoteCheckedAt = now;
      }
      if (Object.keys(patch).length > 0) {
        db.update(serverMods)
          .set({ ...patch, updatedAt: now })
          .where(eq(serverMods.id, kept.id))
          .run();
      }
    });

    return { addedRows, removedCount: removedRows.length };
  }
}
