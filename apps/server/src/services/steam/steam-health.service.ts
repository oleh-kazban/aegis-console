import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import type { SteamCmdHealthDto, SteamCmdHealthStatus } from '@aegis/api-contracts';
import { type DsmDatabase, steamSettings } from '@aegis/database';

import { isHostAbsolutePath } from '../server/server-path-safety';
import { ServiceError } from '../service-error';

import { pathExists } from './steam-fs';
import { resolveSteamCmdBinary } from './steamcmd-paths';

export interface SteamCmdProbeOutcome {
  status: SteamCmdHealthStatus;
  resolvedPath: string | null;
  reason: string | null;
}

/**
 * Cheap existence + executable check for a configured SteamCMD path.
 * Never spawns `steamcmd` (which self-updates and is slow).
 */
export async function probeSteamCmdPath(
  configuredPath: string | null,
  platform: NodeJS.Platform = process.platform,
): Promise<SteamCmdProbeOutcome> {
  const trimmed = configuredPath?.trim() ?? '';
  if (!trimmed) {
    return {
      status: 'not_configured',
      resolvedPath: null,
      reason: 'SteamCMD path is not configured.',
    };
  }

  if (!isHostAbsolutePath(trimmed, platform)) {
    return {
      status: 'not_found',
      resolvedPath: null,
      reason: 'SteamCMD path must be an absolute path for this host.',
    };
  }

  let resolved: string;
  try {
    resolved = await resolveSteamCmdBinary(trimmed);
  } catch (err) {
    return {
      status: 'not_found',
      resolvedPath: null,
      reason: (err as Error).message,
    };
  }

  if (!(await pathExists(resolved))) {
    return {
      status: 'not_found',
      resolvedPath: resolved,
      reason: `SteamCMD binary not found at '${resolved}'.`,
    };
  }

  try {
    const stat = await fs.promises.stat(resolved);
    if (stat.isDirectory()) {
      return {
        status: 'not_found',
        resolvedPath: resolved,
        reason: `Directory '${resolved}' does not contain steamcmd.exe or steamcmd.sh.`,
      };
    }

    if (platform !== 'win32') {
      try {
        await fs.promises.access(resolved, fs.constants.X_OK);
      } catch {
        return {
          status: 'not_executable',
          resolvedPath: resolved,
          reason: `SteamCMD binary '${resolved}' is not executable.`,
        };
      }
    }
  } catch (err) {
    return {
      status: 'not_found',
      resolvedPath: resolved,
      reason: `Failed to inspect SteamCMD path: ${(err as Error).message}`,
    };
  }

  return {
    status: 'ready',
    resolvedPath: path.resolve(resolved),
    reason: null,
  };
}

export class SteamHealthService {
  private cached: SteamCmdHealthDto | null = null;

  constructor(
    private readonly db: DsmDatabase,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** Re-runs the cheap filesystem check against the current DB settings and caches the result. */
  public async refresh(): Promise<SteamCmdHealthDto> {
    const row = this.db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get();
    const configuredPath = row?.steamCmdPath ?? null;
    const workshopPathConfigured = Boolean(row?.steamWorkshopPath?.trim());
    const outcome = await probeSteamCmdPath(configuredPath, this.platform);
    const health: SteamCmdHealthDto = {
      status: outcome.status,
      configuredPath,
      resolvedPath: outcome.resolvedPath,
      workshopPathConfigured,
      reason: outcome.reason,
      checkedAt: new Date().toISOString(),
    };
    this.cached = health;
    return health;
  }

  /** Returns the cached startup/last-save health, or computes it on first access. */
  public async getHealth(): Promise<SteamCmdHealthDto> {
    return this.cached ?? (await this.refresh());
  }

  /**
   * Authoritative just-in-time preflight check before every SteamCMD operation (DSM-00345).
   * Always re-probes disk to guard against TOCTOU removals after startup.
   */
  public async assertReady(): Promise<string> {
    const health = await this.refresh();
    if (health.status !== 'ready' || !health.resolvedPath) {
      throw new ServiceError(
        409,
        'INVALID_STEAMCMD_PATH',
        health.reason ?? 'The SteamCMD path is not configured.',
      );
    }
    return health.resolvedPath;
  }
}
