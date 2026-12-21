import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import {
  type BackgroundTaskDto,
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

const REMOTE_BUILD_CACHE_TTL_MS = 5 * 60_000;

interface CachedRemoteBuild {
  buildId: string | null;
  fetchedAt: number;
}

export interface ServerUpdateServiceDeps {
  db: DsmDatabase;
  steamHealth: SteamHealthService;
  taskRegistry: BackgroundTaskRegistry;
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
    if (!refresh && cached && Date.now() - cached.fetchedAt < REMOTE_BUILD_CACHE_TTL_MS) {
      return { latestBuildId: cached.buildId, reason: null };
    }

    const health = await this.deps.steamHealth.getHealth();
    if (health.status !== 'ready') {
      return { latestBuildId: null, reason: health.reason ?? 'SteamCMD is not configured.' };
    }

    try {
      const vaultKey = settings.steamPasswordEncrypted ? resolveVaultKey() : undefined;
      const result = await this.runner.runSession({
        settings,
        vaultKey,
        commands: ['+app_info_update', '1', '+app_info_print', String(appId)],
        forceAnonymous: branch === 'public' && settings.authMode === 'anonymous',
      });

      const latestBuildId = parseAppInfoBuildId(result.output, branch);
      this.remoteCache.set(cacheKey, { buildId: latestBuildId, fetchedAt: Date.now() });
      return {
        latestBuildId,
        reason: latestBuildId
          ? null
          : `Could not read latest build ID for branch '${branch}' from SteamCMD.`,
      };
    } catch (err) {
      return {
        latestBuildId: null,
        reason: err instanceof Error ? err.message : 'Failed to query Steam for latest build.',
      };
    }
  }

  private buildAppUpdateCommands(
    settings: SteamSettings,
    appId: number,
    branch: string,
    mode: ServerUpdateMode,
  ): string[] {
    const commands: string[] = ['+app_update', String(appId)];
    if (branch !== 'public') {
      commands.push('-beta', branch);
      if (settings.branchPasswordEncrypted) {
        const branchPw = decryptVaultSecret(settings.branchPasswordEncrypted, resolveVaultKey());
        if (branchPw) {
          commands.push('-betapassword', branchPw);
        }
      }
    }
    if (mode === 'verify') {
      commands.push('validate');
    }
    return commands;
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
    const commands = this.buildAppUpdateCommands(settings, appId, branch, mode);
    const vaultKey = settings.steamPasswordEncrypted ? resolveVaultKey() : undefined;
    let appError: string | null = null;

    const result = await this.runner.runSession({
      settings,
      vaultKey,
      preLoginArgs: ['+force_install_dir', server.installPath],
      commands,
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

    const pastVerb = mode === 'verify' ? 'Verified' : 'Updated';
    if (result.cancelled) {
      return mode === 'verify' ? 'Server verification cancelled.' : 'Server update cancelled.';
    }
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
    if (appError) {
      throw new ServiceError(502, 'INTERNAL_SERVER_ERROR', `SteamCMD error: ${appError}`);
    }
    if (result.code !== 0 && result.code !== null) {
      throw new ServiceError(
        502,
        'INTERNAL_SERVER_ERROR',
        `SteamCMD exited with code ${result.code}.`,
      );
    }

    this.remoteCache.delete(`${appId}:${branch}`);
    const updatedLocal = this.readLocalManifest(server.installPath, appId);
    if (updatedLocal.buildId) {
      return `${pastVerb} DayZ Server (build ${updatedLocal.buildId}).`;
    }
    return `${pastVerb} DayZ Server files.`;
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
