import { and, eq, inArray, ne } from 'drizzle-orm';

import {
  type BackgroundTaskDto,
  type BackgroundTaskKind,
  isServerActiveStatus,
  MOD_INSTALL_STATUS,
  MOD_SOURCE_TYPE,
  type ModTaskStage,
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
import type {
  BackgroundTaskRegistry,
  TaskPartialOutcome,
  TaskRunContext,
} from '../tasks/task-registry.service';

import { ModBatchProgress } from './mod-batch-progress';
import {
  classifyFinalizeError,
  formatFailureGroups,
  formatFailureSummary,
  ModStepError,
  REASON_TEXT,
  sanitizeReason,
} from './mod-failure';
import type { SteamHealthService } from './steam-health.service';
import { type SteamRunnerService, steamRunnerService } from './steam-runner.service';
import {
  SteamWorkshopError,
  type SteamWorkshopService,
  steamWorkshopService,
} from './steam-workshop.service';
import { parseSteamCmdProgressLines, type SteamCmdProgressEvent } from './steamcmd-output-parser';
import { assertServerIdleForSteamCmdTask } from './task-start-guard';

/** The slice of a pino logger the batch outcome log needs. */
export interface ModSyncLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface ModSyncServiceDeps {
  db: DsmDatabase;
  steamHealth: SteamHealthService;
  taskRegistry: BackgroundTaskRegistry;
  runner?: SteamRunnerService;
  logger?: ModSyncLogger;
  workshop?: Pick<SteamWorkshopService, 'fetchPublishedFileMetadataMap'>;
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

  /**
   * Fetches Steam metadata for the mods and stores it. Returns the Workshop ids that Steam
   * reported (safe to stamp as synced); empty when the fetch failed, so no stale date is stamped.
   */
  public async refreshWorkshopMetadata(
    mods: readonly ServerMod[],
    serverId: string,
  ): Promise<ReadonlySet<string>> {
    const ids = mods.map(m => m.workshopId).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return new Set();
    try {
      const metadata = await (
        this.deps.workshop ?? steamWorkshopService
      ).fetchPublishedFileMetadataMap(ids);
      const now = new Date();
      for (const mod of mods) {
        const meta = mod.workshopId ? metadata.get(mod.workshopId) : undefined;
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
      return new Set(ids.filter(id => metadata.get(id)?.remoteUpdatedAt));
    } catch (err) {
      // Log the error code only: the message can carry the request URL.
      this.deps.logger?.warn(
        { serverId, code: err instanceof SteamWorkshopError ? err.errorCode : 'UNKNOWN' },
        'Steam metadata fetch failed; mods are not stamped as synced',
      );
      return new Set();
    }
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
      initialItems: new ModBatchProgress([mod]).snapshotItems(),
      run: async ctx =>
        await this.executeWorkshopSession({
          server,
          kind: 'mod_download',
          taskId: ctx.taskId,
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
          workshop: true,
        });
        const outdated =
          !m.syncedWorkshopUpdatedAt ||
          Boolean(
            m.remoteUpdatedAt && m.remoteUpdatedAt.getTime() > m.syncedWorkshopUpdatedAt.getTime(),
          );
        const present =
          diskStatus === MOD_INSTALL_STATUS.INSTALLED ||
          diskStatus === MOD_INSTALL_STATUS.REAL_FOLDER;
        return !present || outdated;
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

    const initialBatch = new ModBatchProgress(targets);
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
      totalItems: initialBatch.total,
      initialItems: initialBatch.snapshotItems(),
      run: async ctx =>
        await this.executeWorkshopSession({
          server,
          kind: 'mod_batch_download',
          taskId: ctx.taskId,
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

    const initialBatch = new ModBatchProgress(targets);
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
      totalItems: initialBatch.total,
      initialItems: initialBatch.snapshotItems(),
      run: async ctx =>
        await this.executeWorkshopSession({
          server,
          kind: 'mod_verify',
          taskId: ctx.taskId,
          mods: targets,
          settings,
          workshopRoot,
          validate: true,
          signal: ctx.signal,
          onProgress: (patch, message) => ctx.updateProgress(patch, message),
        }),
    });
  }

  public async assertPreconditions(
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
    kind: BackgroundTaskKind;
    taskId: string;
    mods: ServerMod[];
    settings: SteamSettings;
    workshopRoot: string;
    validate: boolean;
    signal: AbortSignal;
    onProgress: TaskRunContext['updateProgress'];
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

    const batch = new ModBatchProgress(mods);
    const freshIds = await this.refreshWorkshopMetadata(mods, server.id);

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
          freshIds,
          batch,
          onProgress,
        }),
    });

    const verdict = !result.cancelled && !result.stalled && !result.loginFailure;
    if (verdict) {
      batch.finalizeUnreported(result);
      onProgress(batch.progressPatch());
    }
    if (!result.cancelled && !result.loginFailure) {
      this.logBatchOutcome({ ...params, batch, result });
    }

    const outcome = this.formatWorkshopOutcome({ result, validate, batch });
    if (freshIds.size === modByWorkshopId.size) return outcome;
    const warning =
      ' Warning: Steam update dates could not be fetched for some mods, so they were not marked as synced.';
    return typeof outcome === 'string'
      ? outcome + warning
      : { ...outcome, message: outcome.message + warning };
  }

  /** One warn per failed mod and one info summary. Paths and raw errors appear only in `detail`. */
  private logBatchOutcome(params: {
    server: Server;
    kind: BackgroundTaskKind;
    taskId: string;
    batch: ModBatchProgress;
    result: { code: number | null; cancelled: boolean; stalled: boolean };
  }): void {
    const logger = this.deps.logger;
    if (!logger) return;
    const { server, kind, taskId, batch, result } = params;
    const exit = { code: result.code, cancelled: result.cancelled, stalled: result.stalled };
    for (const { item, detail } of batch.failedRecords()) {
      logger.warn(
        {
          taskId,
          serverId: server.id,
          modId: item.modId,
          workshopId: item.workshopId,
          modName: item.name,
          stage: item.failedAtStage,
          reasonCode: item.reasonCode,
          reason: item.reason,
          detail,
          ...exit,
        },
        'Workshop mod failed',
      );
    }
    const { done, failed } = batch.counts();
    logger.info(
      { taskId, serverId: server.id, kind, done, failed, ...exit },
      'Workshop batch ended',
    );
  }

  public finalizeMod(
    server: Server,
    startedMod: ServerMod,
    {
      workshopRoot,
      workshopAppId,
      stampSynced = true,
    }: { workshopRoot: string; workshopAppId: number; stampSynced?: boolean },
    onStage?: (stage: ModTaskStage) => void,
  ): void {
    // The row captured at task start can be stale: the operator may have removed or disabled the mod.
    const mod = this.deps.db
      .select()
      .from(serverMods)
      .where(eq(serverMods.id, startedMod.id))
      .get();
    if (!mod || (startedMod.enabled && !mod.enabled)) {
      throw new ModStepError(
        'linking',
        'MOD_REMOVED',
        REASON_TEXT.MOD_REMOVED,
        'mod was removed or disabled during the run',
      );
    }
    if (!mod.workshopId) return;
    let stage: ModTaskStage = 'linking';
    try {
      onStage?.(stage);
      const contentDir = workshopItemContentPath(workshopRoot, workshopAppId, mod.workshopId);
      const folderName = mod.folderName.trim() || `@Workshop_${mod.workshopId}`;
      linkWorkshopMod({
        installPath: server.installPath,
        folderName,
        workshopDir: contentDir,
        workshopId: mod.workshopId,
      });

      if (mod.enabled) {
        stage = 'keys';
        onStage?.(stage);
        this.keyService.syncModKeys(server, { ...mod, folderName });
      }

      const now = new Date();
      this.deps.db
        .update(serverMods)
        .set({
          folderName,
          ...(stampSynced
            ? { syncedWorkshopUpdatedAt: mod.remoteUpdatedAt ?? now, lastSyncedAt: now }
            : {}),
          updatedAt: now,
        })
        .where(eq(serverMods.id, mod.id))
        .run();
    } catch (err) {
      throw classifyFinalizeError(err, stage);
    }
  }

  private handleWorkshopLine(params: {
    line: string;
    server: Server;
    workshopRoot: string;
    workshopAppId: number;
    validate: boolean;
    modByWorkshopId: ReadonlyMap<string, ServerMod & { workshopId: string }>;
    freshIds: ReadonlySet<string>;
    batch: ModBatchProgress;
    onProgress: TaskRunContext['updateProgress'];
  }): void {
    const { line } = params;
    for (const event of parseSteamCmdProgressLines(line)) {
      if ('workshopId' in event) this.handleWorkshopEvent(params, event);
    }
  }

  private handleWorkshopEvent(
    params: {
      server: Server;
      workshopRoot: string;
      workshopAppId: number;
      validate: boolean;
      modByWorkshopId: ReadonlyMap<string, ServerMod & { workshopId: string }>;
      freshIds: ReadonlySet<string>;
      batch: ModBatchProgress;
      onProgress: TaskRunContext['updateProgress'];
    },
    event: Extract<
      SteamCmdProgressEvent,
      { kind: 'workshop_start' | 'workshop_success' | 'workshop_error' }
    >,
  ): void {
    const { validate, modByWorkshopId, batch, onProgress } = params;
    const phase = validate ? 'verifying' : 'downloading';
    const label = modByWorkshopId.get(event.workshopId)?.name ?? event.workshopId;
    const patch = () => ({ phase, ...batch.progressPatch() });

    if (event.kind === 'workshop_start') {
      batch.begin(event.workshopId);
      const progress = patch();
      onProgress(
        { ...progress, currentItem: label },
        `${validate ? 'Verifying' : 'Downloading'} ${progress.currentIndex ?? '?'} of ${batch.total} mods: ${label}`,
      );
      return;
    }

    if (event.kind === 'workshop_success') {
      const mod = modByWorkshopId.get(event.workshopId);
      if (!mod || batch.isSettled(event.workshopId)) return;
      this.finalizeBatchMod(params, mod, event.bytes);
      const { done, failed } = batch.counts();
      onProgress(patch(), `Completed ${done + failed}/${batch.total}: ${mod.name}`);
      return;
    }

    if (event.kind === 'workshop_error') {
      if (batch.isSettled(event.workshopId)) return;
      const reason = sanitizeReason(event.reason);
      batch.fail(event.workshopId, { reasonCode: 'STEAMCMD_ITEM_ERROR', reason }, 'downloading');
      onProgress(patch(), `Failed ${label}: ${reason}`);
    }
  }

  private finalizeBatchMod(
    params: {
      server: Server;
      workshopRoot: string;
      workshopAppId: number;
      freshIds: ReadonlySet<string>;
      batch: ModBatchProgress;
      onProgress: TaskRunContext['updateProgress'];
    },
    mod: ServerMod & { workshopId: string },
    bytes?: number,
  ): void {
    const { server, workshopRoot, workshopAppId, freshIds, batch, onProgress } = params;
    try {
      this.finalizeMod(
        server,
        mod,
        { workshopRoot, workshopAppId, stampSynced: freshIds.has(mod.workshopId) },
        stage => {
          batch.setStage(mod.workshopId, stage);
          onProgress(batch.progressPatch());
        },
      );
      batch.succeed(mod.workshopId, bytes);
    } catch (err) {
      const failure = classifyFinalizeError(err, 'linking');
      batch.fail(mod.workshopId, failure, failure.stage);
    }
  }

  private formatWorkshopOutcome(params: {
    result: {
      cancelled: boolean;
      stalled: boolean;
      loginFailure?: 'STEAM_PASSWORD_REJECTED' | 'STEAM_LOGIN_FAILED';
      loginFailureReason?: string;
    };
    validate: boolean;
    batch: ModBatchProgress;
  }): string | TaskPartialOutcome {
    const { result, validate, batch } = params;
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
    const { done, failed } = batch.counts();

    if (failed > 0 && done === 0) {
      throw new ServiceError(
        502,
        'STEAM_WORKSHOP_API_ERROR',
        `Failed to ${verb} mod(s):\n${formatFailureGroups(batch.allItems())}`,
      );
    }

    if (failed > 0) {
      return {
        message: formatFailureSummary({
          done,
          total: batch.total,
          pastVerb,
          items: batch.allItems(),
        }),
        partial: true,
      };
    }

    const suffix = done === 1 ? '' : 's';
    const doneText = validate ? 'verified and repaired' : 'downloaded, linked, and keys synced';
    return `${done} mod${suffix} ${doneText}.`;
  }
}
