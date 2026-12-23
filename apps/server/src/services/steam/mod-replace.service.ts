import { eq, inArray } from 'drizzle-orm';

import {
  MOD_INSTALL_STATUS,
  MOD_SOURCE_TYPE,
  type ReplaceRealFolderItemDto,
  type ReplaceRealFoldersResponseDto,
} from '@aegis/api-contracts';
import {
  type DsmDatabase,
  type Server,
  type ServerMod,
  serverMods,
  type SteamSettings,
  steamSettings,
} from '@aegis/database';

import {
  backupRealModFolder,
  ModBackupError,
  probeModInstallStatus,
  restoreModFolderBackup,
  workshopItemContentPath,
} from '../server/mod-link.service';
import { safeLstat, safeStat } from '../server/server-path-safety';
import { ServiceError } from '../service-error';
import type { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { classifyFinalizeError } from './mod-failure';
import type { ModSyncLogger, ModSyncService } from './mod-sync.service';
import { type SteamRunnerService, steamRunnerService } from './steam-runner.service';
import { assertServerIdleForSteamCmdTask } from './task-start-guard';

export interface ModReplaceServiceDeps {
  db: DsmDatabase;
  taskRegistry: BackgroundTaskRegistry;
  modSync: ModSyncService;
  runner?: SteamRunnerService;
  logger?: ModSyncLogger;
}

type WorkshopMod = ServerMod & { workshopId: string };

const BACKUP_REASON_TEXT = {
  STORAGE_PATH_INVALID: 'the mod folder path is not valid',
  NOT_A_REAL_FOLDER: 'the mod folder is not a real folder',
  BACKUP_FAILED: 'the folder could not be renamed to a backup',
} as const;

/**
 * Backs up (renames, never deletes) real `@folders` that block Workshop linking, then links the
 * Workshop content, or starts a download for mods that have none yet.
 */
export class ModReplaceService {
  constructor(private readonly deps: ModReplaceServiceDeps) {}

  private get runner(): SteamRunnerService {
    return this.deps.runner ?? steamRunnerService;
  }

  public async replace(
    server: Server,
    modIds: readonly string[],
  ): Promise<ReplaceRealFoldersResponseDto> {
    const { db, modSync } = this.deps;
    const uniqueIds = [...new Set(modIds)];
    const rows = new Map(
      db
        .select()
        .from(serverMods)
        .where(inArray(serverMods.id, uniqueIds))
        .all()
        .filter(row => row.serverId === server.id)
        .map(row => [row.id, row]),
    );

    const settings = db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get();
    const workshopRoot = settings?.steamWorkshopPath?.trim();
    if (!settings || !workshopRoot) {
      throw new ServiceError(
        409,
        'STEAM_WORKSHOP_PATH_NOT_CONFIGURED',
        'Configure the Workshop Staging Path in Steam Settings before replacing mod folders.',
      );
    }

    const { results, eligible } = classify(server, uniqueIds, rows);

    const contentExists = (mod: WorkshopMod) =>
      safeStat(workshopItemContentPath(workshopRoot, settings.workshopAppId, mod.workshopId))
        .exists;
    const needsDownload = eligible.filter(mod => !contentExists(mod));
    if (needsDownload.length > 0) {
      await modSync.assertPreconditions(
        server,
        needsDownload.map(mod => mod.workshopId),
      );
    }

    // Fetched before the guards below: they must stay valid through the renames.
    const freshIds = await modSync.refreshWorkshopMetadata(
      eligible.filter(contentExists),
      server.id,
    );

    // No `await` from here to the last rename: the guards stay true while the folders move.
    assertServerIdleForSteamCmdTask({
      db,
      runner: this.runner,
      server,
      message: 'Cannot replace mod folders while the server process is active.',
    });
    if (this.deps.taskRegistry.isSteamCmdBusy()) {
      throw new ServiceError(
        409,
        'TASK_CONCURRENCY_CONFLICT',
        'Another SteamCMD task is running. Try again when it finishes.',
      );
    }

    for (const mod of eligible) {
      results.set(
        mod.id,
        this.replaceOne({
          server,
          mod,
          settings,
          workshopRoot,
          hasContent: contentExists(mod),
          stampSynced: freshIds.has(mod.workshopId),
        }),
      );
    }

    const awaiting = [...results.values()].filter(r => r.outcome === 'awaiting_download');
    return {
      results: uniqueIds.flatMap(id => results.get(id) ?? []),
      ...(awaiting.length > 0 ? await this.startDownload(server, awaiting) : {}),
    };
  }

  /** The backups stay when the download cannot start (D-2); the error is reported, not thrown. */
  private async startDownload(
    server: Server,
    awaiting: readonly ReplaceRealFolderItemDto[],
  ): Promise<Pick<ReplaceRealFoldersResponseDto, 'task' | 'downloadError'>> {
    try {
      const task = await this.deps.modSync.downloadBatch(server, {
        scope: 'selected',
        modIds: awaiting.map(r => r.modId),
      });
      return { task };
    } catch (err) {
      return { downloadError: err instanceof Error ? err.message : String(err) };
    }
  }

  private replaceOne(params: {
    server: Server;
    mod: WorkshopMod;
    settings: SteamSettings;
    workshopRoot: string;
    hasContent: boolean;
    stampSynced: boolean;
  }): ReplaceRealFolderItemDto {
    const { server, mod, settings, workshopRoot, hasContent, stampSynced } = params;
    const base = { modId: mod.id, name: mod.name, folderName: mod.folderName.trim() };
    let backup: ReturnType<typeof backupRealModFolder>;
    try {
      backup = backupRealModFolder({
        installPath: server.installPath,
        folderName: base.folderName,
      });
    } catch (err) {
      const reasonCode = err instanceof ModBackupError ? err.reasonCode : 'BACKUP_FAILED';
      return this.failed({
        server,
        mod,
        item: { ...base, reasonCode, reason: BACKUP_REASON_TEXT[reasonCode] },
        stage: 'linking',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    const { backupName, backupPath, linkPath } = backup;

    if (!hasContent) return { ...base, outcome: 'awaiting_download', backupName };

    try {
      this.deps.modSync.finalizeMod(server, mod, {
        workshopRoot,
        workshopAppId: settings.workshopAppId,
        stampSynced,
      });
      return { ...base, outcome: 'replaced', backupName };
    } catch (err) {
      const failure = classifyFinalizeError(err, 'linking');
      const linkExists = safeLstat(linkPath).exists;
      const restoreError = linkExists ? null : tryRestore(linkPath, backupPath);
      return this.failed({
        server,
        mod,
        item: {
          ...base,
          backupName,
          reasonCode: failure.reasonCode,
          reason: failureReason(failure, { linkExists, restoreError, backupName }),
        },
        stage: failure.stage,
        detail: restoreError ? `${failure.detail}; ${restoreError}` : failure.detail,
      });
    }
  }

  private failed(params: {
    server: Server;
    mod: WorkshopMod;
    item: Omit<ReplaceRealFolderItemDto, 'outcome'>;
    stage: string;
    detail: string;
  }): ReplaceRealFolderItemDto {
    const { server, mod, item, stage, detail } = params;
    this.deps.logger?.warn(
      {
        taskId: null,
        serverId: server.id,
        modId: mod.id,
        workshopId: mod.workshopId,
        modName: mod.name,
        stage,
        reasonCode: item.reasonCode,
        reason: item.reason,
        detail,
        code: null,
        cancelled: false,
        stalled: false,
      },
      'Real folder replace failed',
    );
    return { ...item, outcome: 'failed' };
  }
}

function failureReason(
  failure: { reasonCode: string; reason: string },
  ctx: { linkExists: boolean; restoreError: string | null; backupName: string },
): string {
  if (ctx.restoreError) {
    return `${failure.reason}; restore failed, the original folder is kept as ${ctx.backupName}`;
  }
  if (ctx.linkExists && failure.reasonCode === 'KEYS_FAILED') {
    return `${failure.reason}; the link and the backup stay, check the keys folder and run Verify`;
  }
  return failure.reason;
}

function classify(
  server: Server,
  ids: readonly string[],
  rows: ReadonlyMap<string, ServerMod>,
): { results: Map<string, ReplaceRealFolderItemDto>; eligible: WorkshopMod[] } {
  const results = new Map<string, ReplaceRealFolderItemDto>();
  const eligible: WorkshopMod[] = [];
  for (const id of ids) {
    const row = rows.get(id);
    const skipReason = row ? skipReasonOf(server, row) : 'MOD_NOT_FOUND';
    if (!row) {
      results.set(id, skipped({ id, name: id, folderName: '' }, 'MOD_NOT_FOUND'));
    } else if (skipReason || !row.workshopId) {
      results.set(id, skipped(row, skipReason ?? 'NOT_WORKSHOP'));
    } else {
      eligible.push({ ...row, workshopId: row.workshopId });
    }
  }
  return { results, eligible };
}

function skipReasonOf(server: Server, row: ServerMod): string | null {
  if (row.sourceType !== MOD_SOURCE_TYPE.WORKSHOP || !row.workshopId) return 'NOT_WORKSHOP';
  const status = probeModInstallStatus({
    installPath: server.installPath,
    folderName: row.folderName,
    enabled: row.enabled,
    loadTarget: row.loadTarget,
    workshop: true,
  });
  return status === MOD_INSTALL_STATUS.REAL_FOLDER ? null : 'NOT_A_REAL_FOLDER';
}

function tryRestore(linkPath: string, backupPath: string): string | null {
  try {
    restoreModFolderBackup(linkPath, backupPath);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

const SKIP_REASON_TEXT: Record<string, string> = {
  MOD_NOT_FOUND: 'the mod is not on this server',
  NOT_WORKSHOP: 'the mod is not a Steam Workshop mod',
  NOT_A_REAL_FOLDER: 'the mod folder is not a real folder (already linked or missing)',
};

function skipped(
  mod: { id: string; name: string; folderName: string },
  reasonCode: string,
): ReplaceRealFolderItemDto {
  return {
    modId: mod.id,
    name: mod.name,
    folderName: mod.folderName,
    outcome: 'skipped',
    reasonCode,
    reason: SKIP_REASON_TEXT[reasonCode],
  };
}
