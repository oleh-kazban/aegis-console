import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import {
  type BackgroundTaskDto,
  isSafeSteamArg,
  isServerActiveStatus,
  type ServerUpdateMode,
  type ServerUpdateStatusDto,
} from '@aegis/api-contracts';
import {
  decryptVaultSecret,
  type DsmDatabase,
  resolveVaultKey,
  type Server,
  type SteamSettings,
  steamSettings,
} from '@aegis/database';

import { backupFileToStore, writeFileAtomically } from '../server/config-atomic-writer';
import { SERVER_DZ_FILENAME } from '../server/server-dz-config.service';
import { ServiceError } from '../service-error';
import type { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import type { SteamHealthService } from './steam-health.service';
import { type SteamRunnerService, steamRunnerService } from './steam-runner.service';
import {
  type LocalAppManifest,
  parseAppInfoBuildId,
  parseAppManifestAcf,
  parseSteamCmdProgressLine,
} from './steamcmd-output-parser';
import { assertServerIdleForSteamCmdTask } from './task-start-guard';

const REMOTE_BUILD_CACHE_TTL_MS = 5 * 60_000;
const REMOTE_BUILD_MIN_REFRESH_MS = 30_000;
const RESTORED_NOTE = ' serverDZ.cfg was changed by the update and has been restored.';

interface CachedRemoteBuild {
  buildId: string | null;
  failureReason: string | null;
  fetchedAt: number;
}

export interface ServerUpdateServiceDeps {
  db: DsmDatabase;
  steamHealth: SteamHealthService;
  taskRegistry: BackgroundTaskRegistry;
  backupRootDir: string;
  runner?: SteamRunnerService;
}

/**
 * Checks for DayZ Dedicated Server updates (`appmanifest_<appId>.acf` vs SteamCMD `+app_info_print`)
 * and runs stopped-only `+app_update <appId> [validate]` tasks (DSM-00377, DSM-00378).
 */
export class ServerUpdateService {
  private readonly remoteCache = new Map<string, CachedRemoteBuild>();

  constructor(private readonly deps: ServerUpdateServiceDeps) {}

  private get runner(): SteamRunnerService {
    return this.deps.runner ?? steamRunnerService;
  }

  public readLocalManifest(installPath: string, appId: number): LocalAppManifest {
    const acfPath = path.join(installPath, 'steamapps', `appmanifest_${appId}.acf`);
    try {
      const content = fs.readFileSync(acfPath, 'utf8');
      return parseAppManifestAcf(content);
    } catch {
      return { buildId: null, lastUpdated: null };
    }
  }

  public async getUpdateStatus(
    server: Server,
    options: { refresh?: boolean } = {},
  ): Promise<ServerUpdateStatusDto> {
    const settings = this.getSteamSettings();
    const appId = settings.gameServerAppId;
    const branch = settings.branch || 'public';
    const local = this.readLocalManifest(server.installPath, appId);
    const checkedAt = new Date().toISOString();

    const { latestBuildId, reason: fetchReason } = await this.resolveRemoteBuildId(
      settings,
      appId,
      branch,
      Boolean(options.refresh),
    );

    let status: ServerUpdateStatusDto['status'] = 'unknown';
    let reason = fetchReason;
    if (local.buildId && latestBuildId) {
      status = local.buildId === latestBuildId ? 'up_to_date' : 'update_available';
    } else if (!local.buildId && !reason) {
      reason = `Local appmanifest_${appId}.acf not found in server directory.`;
    }

    return {
      status,
      appId,
      branch,
      installedBuildId: local.buildId,
      latestBuildId,
      installedUpdatedAt: local.lastUpdated ? local.lastUpdated.toISOString() : null,
      checkedAt,
      reason,
    };
  }

  public async startUpdate(server: Server, mode: ServerUpdateMode): Promise<BackgroundTaskDto> {
    if (isServerActiveStatus(server.status)) {
      throw new ServiceError(
        409,
        'SERVER_RUNNING_CONFIG_LOCKED',
        'Cannot update or verify server files while the server process is active.',
        { params: { id: server.id, name: server.name, status: server.status } },
      );
    }

    await this.deps.steamHealth.assertReady();
    const settings = this.getSteamSettings();
    const appId = settings.gameServerAppId;
    const branch = settings.branch || 'public';

    return this.deps.taskRegistry.startSteamCmdTask({
      kind: mode === 'verify' ? 'server_verify' : 'server_update',
      serverId: server.id,
      guard: () =>
        assertServerIdleForSteamCmdTask({
          db: this.deps.db,
          runner: this.runner,
          server,
          message: 'Cannot update or verify server files while the server process is active.',
        }),
      label: mode === 'verify' ? `Verify ${server.name}` : `Update ${server.name}`,
      initialPhase: 'signing_in',
      run: async ctx =>
        await this.executeAppUpdate({
          server,
          settings,
          appId,
          branch,
          mode,
          signal: ctx.signal,
          onProgress: (percent, phase) =>
            ctx.updateProgress({ percent, phase }, `${phase} (${percent}%)`),
        }),
    });
  }

  private async resolveRemoteBuildId(
    settings: SteamSettings,
    appId: number,
    branch: string,
    refresh: boolean,
  ): Promise<{ latestBuildId: string | null; reason: string | null }> {
    const cacheKey = `${appId}:${branch}`;
    const cached = this.remoteCache.get(cacheKey);
    // A cached failure only lasts for the refresh floor, so a retry never signs in again within it.
    const maxAgeMs =
      refresh || cached?.failureReason ? REMOTE_BUILD_MIN_REFRESH_MS : REMOTE_BUILD_CACHE_TTL_MS;
    if (cached && Date.now() - cached.fetchedAt < maxAgeMs) {
      return { latestBuildId: cached.buildId, reason: cached.failureReason };
    }

    // Never take the single-flight SteamCMD lock for a status check: serve the cache or report unknown.
    const isBusy = (): boolean => this.runner.isBusy() || this.deps.taskRegistry.isSteamCmdBusy();
    const busyResult = (): { latestBuildId: string | null; reason: string | null } =>
      cached
        ? { latestBuildId: cached.buildId, reason: cached.failureReason }
        : { latestBuildId: null, reason: 'SteamCMD is busy; the latest build is not known yet.' };
    if (isBusy()) return busyResult();

    const health = await this.deps.steamHealth.getHealth();
    if (health.status !== 'ready') {
      return { latestBuildId: null, reason: health.reason ?? 'SteamCMD is not configured.' };
    }
    // A task may have taken the runner while health was awaited; re-check with no await before runSession.
    if (isBusy()) return busyResult();

    try {
      const vaultKey = settings.steamPasswordEncrypted ? resolveVaultKey() : undefined;
      const result = await this.runner.runSession({
        settings,
        vaultKey,
        commands: ['+app_info_update', '1', '+app_info_print', String(appId)],
        forceAnonymous: branch === 'public' && settings.authMode === 'anonymous',
      });

      const latestBuildId = parseAppInfoBuildId(result.output, branch);
      this.remoteCache.set(cacheKey, {
        buildId: latestBuildId,
        failureReason: null,
        fetchedAt: Date.now(),
      });
      return {
        latestBuildId,
        reason: latestBuildId
          ? null
          : `Could not read latest build ID for branch '${branch}' from SteamCMD.`,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Failed to query Steam for latest build.';
      if (err instanceof ServiceError && err.errorCode === 'TASK_CONCURRENCY_CONFLICT') {
        return busyResult();
      }
      this.remoteCache.set(cacheKey, {
        buildId: null,
        failureReason: reason,
        fetchedAt: Date.now(),
      });
      return { latestBuildId: null, reason };
    }
  }

  private buildAppUpdateCommands(
    settings: SteamSettings,
    appId: number,
    branch: string,
    mode: ServerUpdateMode,
  ): { commands: string[]; secrets: string[] } {
    const commands: string[] = ['+app_update', String(appId)];
    const secrets: string[] = [];
    if (branch !== 'public') {
      if (!isSafeSteamArg(branch)) {
        throw new ServiceError(400, 'VALIDATION_FAILED', 'The branch name is not valid.');
      }
      commands.push('-beta', branch);
      if (settings.branchPasswordEncrypted) {
        const branchPw = decryptVaultSecret(settings.branchPasswordEncrypted, resolveVaultKey());
        if (branchPw) {
          if (!isSafeSteamArg(branchPw)) {
            throw new ServiceError(400, 'VALIDATION_FAILED', 'The branch password is not valid.');
          }
          // Known limit: SteamCMD has no stdin option for it, so the password is visible in the process list.
          commands.push('-betapassword', branchPw);
          secrets.push(branchPw);
        }
      }
    }
    if (mode === 'verify') {
      commands.push('validate');
    }
    return { commands, secrets };
  }

  private async executeAppUpdate(params: {
    server: Server;
    settings: SteamSettings;
    appId: number;
    branch: string;
    mode: ServerUpdateMode;
    signal: AbortSignal;
    onProgress: (percent: number, phase: string) => void;
  }): Promise<string> {
    const { server, settings, appId, branch, mode, signal, onProgress } = params;
    const { commands, secrets } = this.buildAppUpdateCommands(settings, appId, branch, mode);
    const vaultKey = settings.steamPasswordEncrypted ? resolveVaultKey() : undefined;
    let appError: string | null = null;

    const snapshot = this.snapshotServerConfig(server);
    let result: Awaited<ReturnType<SteamRunnerService['runSession']>>;
    try {
      result = await this.runner.runSession({
        settings,
        vaultKey,
        preLoginArgs: ['+force_install_dir', server.installPath],
        commands,
        secrets,
        signal,
        onStatusChange: status => {
          this.deps.db
            .update(steamSettings)
            .set({ sessionStatus: status, updatedAt: new Date() })
            .where(eq(steamSettings.id, 'default'))
            .run();
        },
        onLine: line => {
          const event = parseSteamCmdProgressLine(line);
          if (event?.kind === 'app_progress') {
            onProgress(event.percent, event.phase);
          } else if (event?.kind === 'app_error') {
            appError = event.reason;
          }
        },
      });
    } catch (err) {
      this.restoreAfterFailure(server, snapshot, err);
      throw err;
    }
    const note = this.restoreServerConfig(server, snapshot) ? RESTORED_NOTE : '';

    const pastVerb = mode === 'verify' ? 'Verified' : 'Updated';
    if (result.cancelled) {
      return `${mode === 'verify' ? 'Server verification cancelled.' : 'Server update cancelled.'}${note}`;
    }
    if (result.stalled) {
      throw new ServiceError(504, 'STEAM_LOGIN_FAILED', `SteamCMD stalled without output.${note}`);
    }
    if (result.loginFailure) {
      throw new ServiceError(
        502,
        result.loginFailure,
        `${result.loginFailureReason ?? 'SteamCMD sign-in failed.'}${note}`,
      );
    }
    if (appError) {
      throw new ServiceError(502, 'INTERNAL_SERVER_ERROR', `SteamCMD error: ${appError}${note}`);
    }
    if (result.code !== 0 && result.code !== null) {
      throw new ServiceError(
        502,
        'INTERNAL_SERVER_ERROR',
        `SteamCMD exited with code ${result.code}.${note}`,
      );
    }

    this.remoteCache.delete(`${appId}:${branch}`);
    const updatedLocal = this.readLocalManifest(server.installPath, appId);
    if (updatedLocal.buildId) {
      return `${pastVerb} DayZ Server (build ${updatedLocal.buildId}).${note}`;
    }
    return `${pastVerb} DayZ Server files.${note}`;
  }

  /** Backs up `serverDZ.cfg` and returns its bytes; `null` when the file does not exist. */
  private snapshotServerConfig(server: Server): { content: Buffer; backupPath: string } | null {
    const targetPath = path.join(server.installPath, SERVER_DZ_FILENAME);
    try {
      const backupPath = backupFileToStore({
        targetPath,
        serverId: server.id,
        fileName: SERVER_DZ_FILENAME,
        backupRootDir: this.deps.backupRootDir,
      });
      return backupPath ? { content: fs.readFileSync(targetPath), backupPath } : null;
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unknown error';
      throw new ServiceError(
        500,
        'INTERNAL_SERVER_ERROR',
        `Cannot back up ${SERVER_DZ_FILENAME} before the update, so SteamCMD was not started: ${reason}`,
      );
    }
  }

  /** A failed run also says that the config was restored; the error keeps its code. */
  private restoreAfterFailure(
    server: Server,
    snapshot: { content: Buffer; backupPath: string } | null,
    err: unknown,
  ): void {
    if (this.restoreServerConfig(server, snapshot) && err instanceof Error) {
      err.message += RESTORED_NOTE;
    }
  }

  /** Restores the snapshot when the update changed or removed the file; returns whether it did. */
  private restoreServerConfig(
    server: Server,
    snapshot: { content: Buffer; backupPath: string } | null,
  ): boolean {
    if (!snapshot) {
      return false;
    }
    const targetPath = path.join(server.installPath, SERVER_DZ_FILENAME);
    try {
      const result = writeFileAtomically({
        targetPath,
        content: snapshot.content,
        serverId: server.id,
        fileName: SERVER_DZ_FILENAME,
        backupRootDir: this.deps.backupRootDir,
      });
      return result.written;
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unknown error';
      throw new ServiceError(
        500,
        'INTERNAL_SERVER_ERROR',
        `The update changed ${SERVER_DZ_FILENAME} and it could not be restored (${reason}). The original is saved at ${snapshot.backupPath}.`,
      );
    }
  }

  private getSteamSettings(): SteamSettings {
    const row = this.deps.db
      .select()
      .from(steamSettings)
      .where(eq(steamSettings.id, 'default'))
      .get();
    if (!row) {
      throw new ServiceError(409, 'INVALID_STEAMCMD_PATH', 'Steam settings are not initialized.');
    }
    return row;
  }
}
