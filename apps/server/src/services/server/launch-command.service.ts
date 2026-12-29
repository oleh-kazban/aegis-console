import {
  type LaunchCommandDto,
  type LaunchCommandPreviewDto,
  launchCommandPreviewSchema,
  type LaunchOptionsDto,
  launchOptionsSchema,
  type LaunchPlatform,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';
import { collectModLaunchFolders, compileLaunchCommand } from '@aegis/dayz-config';

import { type FolderedMod, type ModFolderResolution, resolveModFolders } from './mod-folders';

/** DayZ ships Windows and Linux dedicated servers only; every non-Windows host is treated as Linux. */
export function resolveLaunchPlatform(
  platform: NodeJS.Platform = process.platform,
): LaunchPlatform {
  return platform === 'win32' ? 'win32' : 'linux';
}

/** Stored launch options normalised through the contract (rows predating a key get its default). */
export function readLaunchOptions(server: Pick<Server, 'launchOptions'>): LaunchOptionsDto {
  return launchOptionsSchema.parse(server.launchOptions ?? {});
}

export function areLaunchOptionsEqual(a: LaunchOptionsDto, b: LaunchOptionsDto): boolean {
  return (Object.keys(a) as (keyof LaunchOptionsDto)[]).every(key => a[key] === b[key]);
}

/**
 * Builds the launch execution contract (DSM-00125) for a server's saved state. The process
 * supervisor (DSM-00113) must use the returned `command` as-is:
 * `spawn(command.executable, command.args, { cwd: command.cwd, shell: false })`,
 * refusing to start when `command.ready` is false.
 */
export function buildLaunchCommandPreview(
  server: Pick<Server, 'id' | 'installPath' | 'profilePath' | 'gamePort' | 'launchOptions'>,
  mods: readonly FolderedMod[],
  platform: LaunchPlatform = resolveLaunchPlatform(),
  folders: ModFolderResolution<FolderedMod> = resolveModFolders(server.installPath, mods),
): LaunchCommandPreviewDto {
  const modContext = collectModLaunchFolders(folders.mods);
  const compiled = compileLaunchCommand({
    platform,
    installPath: server.installPath,
    profilePath: server.profilePath,
    gamePort: server.gamePort,
    launchOptions: readLaunchOptions(server),
    mods: modContext,
  });
  // The compiler is pure (it also runs in the browser), so the disk check is added here.
  const command: LaunchCommandDto = folders.problem
    ? {
        ...compiled,
        ready: false,
        args: [],
        commandLine: '',
        segments: [],
        issues: [
          ...compiled.issues.filter(issue => issue.severity === 'error'),
          {
            severity: 'error',
            code: 'LAUNCH_MOD_FOLDER_NOT_FOUND',
            message: folders.problem,
            details: folders.details,
            field: 'mods',
          },
        ],
      }
    : compiled;

  return launchCommandPreviewSchema.parse({
    serverId: server.id,
    platform,
    mods: modContext,
    command,
    editLock: null,
  });
}
