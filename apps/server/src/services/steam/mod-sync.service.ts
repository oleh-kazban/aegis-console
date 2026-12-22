import { and, eq, inArray, ne } from 'drizzle-orm';

import {
  type BackgroundTaskDto,
  isServerActiveStatus,
  MOD_INSTALL_STATUS,
  MOD_SOURCE_TYPE,
} from '@aegis/api-contracts';
import {
  type DsmDatabase,
  resolveVaultKey,
  type Server,
  type ServerMod,
  serverMods,
  servers,
  type SteamSettings,
  steamSettings,
} from '@aegis/database';

import { ModKeyService } from '../server/mod-key.service';
import {
  linkWorkshopMod,
  probeModInstallStatus,
  workshopItemContentPath,
} from '../server/mod-link.service';
import { ServiceError } from '../service-error';
import type { BackgroundTaskRegistry, TaskPartialOutcome } from '../tasks/task-registry.service';

import type { SteamHealthService } from './steam-health.service';
import { type SteamRunnerService, steamRunnerService } from './steam-runner.service';
import { parseSteamCmdProgressLine } from './steamcmd-output-parser';
import { assertServerIdleForSteamCmdTask } from './task-start-guard';

export interface ModSyncServiceDeps {
  db: DsmDatabase;
  steamHealth: SteamHealthService;
  taskRegistry: BackgroundTaskRegistry;
  runner?: SteamRunnerService;
}

/**
 * Orchestrates SteamCMD Workshop mod downloads, batch updates, and file-integrity verification
 * in a single SteamCMD login session, followed by cross-platform `@folder` linking and `.bikey`
 * reconciliation (DSM-00335, DSM-00371, DSM-00375, DSM-00379).
 */
export class ModSyncService {
  private readonly keyService: ModKeyService;

  constructor(private readonly deps: ModSyncServiceDeps) {
    this.keyService = new ModKeyService(deps.db);
  }

  private get runner(): SteamRunnerService {
    return this.deps.runner ?? steamRunnerService;
  }

  public async downloadMod(server: Server, mod: ServerMod): Promise<BackgroundTaskDto> {
    if (mod.sourceType !== MOD_SOURCE_TYPE.WORKSHOP || !mod.workshopId) {
      throw new ServiceError(
        400,
        'VALIDATION_FAILED',
        'Only Steam Workshop mods can be downloaded via SteamCMD.',
      );
    }

    const { settings, workshopRoot } = await this.assertPreconditions(server, [mod.workshopId]);

    return this.deps.taskRegistry.startSteamCmdTask({
      kind: 'mod_download',
      serverId: server.id,
      workshopIds: [mod.workshopId],
      guard: this.startGuard(server, [mod.workshopId]),
      label: `Download ${mod.name}`,
      initialPhase: 'signing_in',
      totalItems: 1,
      run: async ctx =>
        await this.executeWorkshopSession({
          server,
          mods: [mod],
          settings,
          workshopRoot,
          validate: false,
          signal: ctx.signal,
          onProgress: (patch, message) => ctx.updateProgress(patch, message),
        }),
    });
  }

  public async downloadBatch(
    server: Server,
    options: { modIds?: string[]; scope: 'missing_and_outdated' | 'selected' },
  ): Promise<BackgroundTaskDto> {
    const allMods = this.deps.db
      .select()
      .from(serverMods)
      .where(eq(serverMods.serverId, server.id))
      .all();

    const workshopMods = allMods.filter(
      (m): m is ServerMod & { workshopId: string } =>
        m.sourceType === MOD_SOURCE_TYPE.WORKSHOP && Boolean(m.workshopId),
    );

    let targets: (ServerMod & { workshopId: string })[];
    if (options.scope === 'selected' && options.modIds && options.modIds.length > 0) {
      const wanted = new Set(options.modIds);
      targets = workshopMods.filter(m => wanted.has(m.id));
    } else {
      const trackedKeys = this.keyService.getTrackedKeyMapForServer(server.id);
      targets = workshopMods.filter(m => {
        const diskStatus = probeModInstallStatus({
          installPath: server.installPath,
          folderName: m.folderName,
          enabled: m.enabled,
          loadTarget: m.loadTarget,
          trackedKeyNames: trackedKeys.get(m.id),
        });
        const outdated =
          !m.syncedWorkshopUpdatedAt ||
          Boolean(
            m.remoteUpdatedAt && m.remoteUpdatedAt.getTime() > m.syncedWorkshopUpdatedAt.getTime(),
          );
        return diskStatus !== MOD_INSTALL_STATUS.INSTALLED || outdated;
      });
    }

    if (targets.length === 0) {
      throw new ServiceError(
        400,
        'VALIDATION_FAILED',
        'No missing or outdated Workshop mods need downloading.',
      );
    }

    const { settings, workshopRoot } = await this.assertPreconditions(
      server,
      targets.map(m => m.workshopId),
    );

    return this.deps.taskRegistry.startSteamCmdTask({
      kind: 'mod_batch_download',
      serverId: server.id,
      workshopIds: targets.map(m => m.workshopId),
      guard: this.startGuard(
        server,
        targets.map(m => m.workshopId),
      ),
      label: `Download ${targets.length} mod${targets.length === 1 ? '' : 's'}`,
      initialPhase: 'signing_in',
      totalItems: targets.length,
      run: async ctx =>
        await this.executeWorkshopSession({
          server,
          mods: targets,
          settings,
          workshopRoot,
          validate: false,
          signal: ctx.signal,
          onProgress: (patch, message) => ctx.updateProgress(patch, message),
        }),
    });
  }

  public async verifyMods(server: Server, options: { modId?: string }): Promise<BackgroundTaskDto> {
    const allMods = this.deps.db
      .select()
      .from(serverMods)
      .where(eq(serverMods.serverId, server.id))
      .all();

    const targets = allMods.filter(
      (m): m is ServerMod & { workshopId: string } =>
        m.sourceType === MOD_SOURCE_TYPE.WORKSHOP &&
        Boolean(m.workshopId) &&
        (options.modId ? m.id === options.modId : m.enabled),
    );

    if (targets.length === 0) {
      throw new ServiceError(
        400,
        'VALIDATION_FAILED',
        options.modId
          ? 'Selected mod is not a Steam Workshop mod.'
          : 'No enabled Steam Workshop mods to verify.',
      );
    }

    const { settings, workshopRoot } = await this.assertPreconditions(
      server,
      targets.map(m => m.workshopId),
    );

    return this.deps.taskRegistry.startSteamCmdTask({
      kind: 'mod_verify',
      serverId: server.id,
      workshopIds: targets.map(m => m.workshopId),
      guard: this.startGuard(
        server,
        targets.map(m => m.workshopId),
      ),
      label:
        targets.length === 1
          ? `Verify ${targets[0].name}`
          : `Verify ${targets.length} enabled mods`,
      initialPhase: 'signing_in',
      totalItems: targets.length,
      run: async ctx =>
        await this.executeWorkshopSession({
          server,
          mods: targets,
          settings,
          workshopRoot,
          validate: true,
          signal: ctx.signal,
          onProgress: (patch, message) => ctx.updateProgress(patch, message),
        }),
    });
  }

  private async assertPreconditions(
    server: Server,
    workshopIds: string[],
  ): Promise<{ settings: SteamSettings; workshopRoot: string }> {
    if (isServerActiveStatus(server.status)) {
      throw new ServiceError(
        409,
        'SERVER_RUNNING_CONFIG_LOCKED',
        'Cannot download or verify mods while the server process is active.',
        { params: { id: server.id, name: server.name, status: server.status } },
      );
    }

    await this.deps.steamHealth.assertReady();

    const settings = this.deps.db
      .select()
      .from(steamSettings)
      .where(eq(steamSettings.id, 'default'))
      .get();

    const workshopRoot = settings?.steamWorkshopPath?.trim();
    if (!settings || !workshopRoot) {
      throw new ServiceError(
        409,
        'STEAM_WORKSHOP_PATH_NOT_CONFIGURED',
        'Configure the Workshop Staging Path in Steam Settings before downloading mods.',
      );
    }

    this.assertNoActiveSibling(server, workshopIds);

    return { settings, workshopRoot };
  }

  /** Synchronous last check before the task registers: fresh server row, idle runner, idle siblings. */
  private startGuard(server: Server, workshopIds: string[]): () => void {
    return () => {
      assertServerIdleForSteamCmdTask({
        db: this.deps.db,
        runner: this.runner,
        server,
        message: 'Cannot download or verify mods while the server process is active.',
      });
      this.assertNoActiveSibling(server, workshopIds);
    };
  }

  /** Sibling-server shared-cache guard: refuse mutating shared Workshop PBOs under another active server. */
  private assertNoActiveSibling(server: Server, workshopIds: string[]): void {
    if (workshopIds.length === 0) return;
    const siblingConflicts = this.deps.db
      .select({
        serverName: servers.name,
        status: servers.status,
        workshopId: serverMods.workshopId,
      })
      .from(serverMods)
      .innerJoin(servers, eq(serverMods.serverId, servers.id))
      .where(and(ne(serverMods.serverId, server.id), inArray(serverMods.workshopId, workshopIds)))
      .all()
      .filter(row => isServerActiveStatus(row.status));

    if (siblingConflicts.length > 0) {
      const names = [...new Set(siblingConflicts.map(c => c.serverName))].join(', ');
      throw new ServiceError(
        409,
        'SERVER_RUNNING_CONFIG_LOCKED',
        `Cannot update shared Workshop mod(s) while another server using them is active (${names}).`,
        { params: { id: server.id, name: names, status: 'running' } },
      );
    }
  }

  private async executeWorkshopSession(params: {
    server: Server;
    mods: ServerMod[];
    settings: SteamSettings;
    workshopRoot: string;
    validate: boolean;
    signal: AbortSignal;
    onProgress: (
      patch: {
        percent?: number | null;
        phase?: string;
        currentItem?: string | null;
        completedItems?: number;
        totalItems?: number;
      },
      message?: string | null,
    ) => void;
  }): Promise<string | TaskPartialOutcome> {
    const { server, mods, settings, workshopRoot, validate, signal, onProgress } = params;
    const workshopAppId = settings.workshopAppId;
    const modByWorkshopId = new Map(
      mods
        .filter((m): m is ServerMod & { workshopId: string } => Boolean(m.workshopId))
        .map(m => [m.workshopId, m]),
    );

    const commands: string[] = [];
    for (const mod of mods) {
      if (!mod.workshopId) continue;
      commands.push('+workshop_download_item', String(workshopAppId), mod.workshopId);
      if (validate) commands.push('validate');
    }

    const succeededIds = new Set<string>();
    const failedItems: { name: string; reason: string }[] = [];
    const progressState = { completedCount: 0, total: mods.length };

    const vaultKey = settings.steamPasswordEncrypted ? resolveVaultKey() : undefined;

    const result = await this.runner.runSession({
      settings,
      vaultKey,
      preLoginArgs: ['+force_install_dir', workshopRoot],
      commands,
      signal,
      onStatusChange: status => {
        this.deps.db
          .update(steamSettings)
          .set({ sessionStatus: status, updatedAt: new Date() })
          .where(eq(steamSettings.id, 'default'))
          .run();
      },
      onLine: line =>
        this.handleWorkshopLine({
          line,
          server,
          workshopRoot,
          workshopAppId,
          validate,
          modByWorkshopId,
          succeededIds,
          failedItems,
          progressState,
          onProgress,
        }),
    });

    return this.formatWorkshopOutcome({
      result,
      validate,
      succeededIds,
      failedItems,
      total: mods.length,
      requestedMods: [...modByWorkshopId.entries()].map(([id, m]) => ({ id, name: m.name })),
    });
  }

  private finalizeModOnDisk(
    server: Server,
    startedMod: ServerMod,
    workshopRoot: string,
    workshopAppId: number,
  ): void {
    // The row captured at task start can be stale: the operator may have removed or disabled the mod.
    const mod = this.deps.db
      .select()
      .from(serverMods)
      .where(eq(serverMods.id, startedMod.id))
      .get();
    if (!mod || (startedMod.enabled && !mod.enabled)) {
      throw new Error('mod was removed or disabled during the run');
    }
    if (!mod.workshopId) return;
    const contentDir = workshopItemContentPath(workshopRoot, workshopAppId, mod.workshopId);
    const folderName = mod.folderName.trim() || `@Workshop_${mod.workshopId}`;
    linkWorkshopMod({
      installPath: server.installPath,
      folderName,
      workshopDir: contentDir,
      workshopId: mod.workshopId,
    });

    if (mod.enabled) {
      this.keyService.syncModKeys(server, { ...mod, folderName });
    }

    const now = new Date();
    this.deps.db
      .update(serverMods)
      .set({
        folderName,
        syncedWorkshopUpdatedAt: mod.remoteUpdatedAt ?? now,
        lastSyncedAt: now,
        updatedAt: now,
      })
      .where(eq(serverMods.id, mod.id))
      .run();
  }

  private handleWorkshopLine(params: {
    line: string;
    server: Server;
    workshopRoot: string;
    workshopAppId: number;
    validate: boolean;
    modByWorkshopId: ReadonlyMap<string, ServerMod & { workshopId: string }>;
    succeededIds: Set<string>;
    failedItems: { name: string; reason: string }[];
    progressState: { completedCount: number; total: number };
    onProgress: (
      patch: {
        percent?: number | null;
        phase?: string;
        currentItem?: string | null;
        completedItems?: number;
        totalItems?: number;
      },
      message?: string | null,
    ) => void;
  }): void {
    const {
      line,
      server,
      workshopRoot,
      workshopAppId,
      validate,
      modByWorkshopId,
      succeededIds,
      failedItems,
      progressState,
      onProgress,
    } = params;
    const event = parseSteamCmdProgressLine(line);
    if (!event) return;

    const phase = validate ? 'verifying' : 'downloading';
    if (event.kind === 'workshop_start') {
      const label = modByWorkshopId.get(event.workshopId)?.name ?? event.workshopId;
      onProgress(
        {
          phase,
          currentItem: label,
          completedItems: progressState.completedCount,
          totalItems: progressState.total,
          percent: Math.round((progressState.completedCount / progressState.total) * 100),
        },
        `${validate ? 'Verifying' : 'Downloading'} ${label}…`,
      );
      return;
    }

    if (event.kind === 'workshop_success') {
      const mod = modByWorkshopId.get(event.workshopId);
      if (!mod || succeededIds.has(event.workshopId)) return;
      try {
        this.finalizeModOnDisk(server, mod, workshopRoot, workshopAppId);
        succeededIds.add(event.workshopId);
      } catch (err) {
        failedItems.push({
          name: mod.name,
          reason: err instanceof Error ? err.message : 'Post-download link/key step failed',
        });
      }
      progressState.completedCount += 1;
      onProgress(
        {
          phase,
          currentItem: mod.name,
          completedItems: progressState.completedCount,
          totalItems: progressState.total,
          percent: Math.round((progressState.completedCount / progressState.total) * 100),
        },
        `Completed ${progressState.completedCount}/${progressState.total}: ${mod.name}`,
      );
      return;
    }

    if (event.kind === 'workshop_error') {
      const label = modByWorkshopId.get(event.workshopId)?.name ?? event.workshopId;
      failedItems.push({ name: label, reason: event.reason });
      progressState.completedCount += 1;
      onProgress(
        {
          phase,
          completedItems: progressState.completedCount,
          totalItems: progressState.total,
          percent: Math.round((progressState.completedCount / progressState.total) * 100),
        },
        `Failed ${label}: ${event.reason}`,
      );
    }
  }

  private markMissingAsFailed(
    code: number | null,
    requestedMods: { id: string; name: string }[],
    succeededIds: ReadonlySet<string>,
    failedItems: { name: string; reason: string }[],
  ): void {
    const reportedNames = new Set(failedItems.map(f => f.name));
    const exitReason =
      code !== null && code !== 0 ? `SteamCMD exited with code ${code}` : 'no result from SteamCMD';
    for (const mod of requestedMods) {
      if (!succeededIds.has(mod.id) && !reportedNames.has(mod.name)) {
        failedItems.push({ name: mod.name, reason: exitReason });
      }
    }
  }

  private formatWorkshopOutcome(params: {
    result: {
      cancelled: boolean;
      stalled: boolean;
      loginFailure?: 'STEAM_PASSWORD_REJECTED' | 'STEAM_LOGIN_FAILED';
      loginFailureReason?: string;
      code: number | null;
    };
    validate: boolean;
    succeededIds: ReadonlySet<string>;
    failedItems: { name: string; reason: string }[];
    total: number;
    requestedMods: { id: string; name: string }[];
  }): string | TaskPartialOutcome {
    const { result, validate, succeededIds, failedItems, total, requestedMods } = params;
    if (result.cancelled) return 'Mod sync cancelled.';
    if (result.stalled) {
      throw new ServiceError(504, 'STEAM_LOGIN_FAILED', 'SteamCMD stalled without output.');
    }
    if (result.loginFailure) {
      throw new ServiceError(
        502,
        result.loginFailure,
        result.loginFailureReason ?? 'SteamCMD sign-in failed.',
      );
    }

    const verb = validate ? 'verify' : 'download';
    const pastVerb = validate ? 'verified' : 'installed';

    this.markMissingAsFailed(result.code, requestedMods, succeededIds, failedItems);

    if (failedItems.length > 0 && succeededIds.size === 0) {
      const detail = failedItems.map(f => `${f.name} (${f.reason})`).join('; ');
      throw new ServiceError(
        502,
        'STEAM_WORKSHOP_API_ERROR',
        `Failed to ${verb} mod(s): ${detail}`,
      );
    }

    if (failedItems.length > 0) {
      const names = failedItems.map(f => f.name).join(', ');
      return {
        message: `${succeededIds.size}/${total} mods ${pastVerb}; ${failedItems.length} failed (${names}).`,
        partial: true,
      };
    }

    const suffix = succeededIds.size === 1 ? '' : 's';
    const doneText = validate ? 'verified and repaired' : 'downloaded, linked, and keys synced';
    return `${succeededIds.size} mod${suffix} ${doneText}.`;
  }
}
