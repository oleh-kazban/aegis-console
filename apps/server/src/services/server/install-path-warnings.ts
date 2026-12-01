import { SERVER_WARNING_CODE, type ServerWarningDto } from '@aegis/api-contracts';

import { ConfigStorageError } from './config-atomic-writer';
import { resolveInstallRoot } from './server-dz-config.service';
import { serverExecutableName } from './server-fs-inspector.service';
import { getPlatformPathImpl, safeStat } from './server-path-safety';

/** Problems with a new server's install folder that must not block creating it (D4). */
export function detectInstallPathWarnings(
  installPath: string,
  platform: NodeJS.Platform,
): ServerWarningDto[] {
  let root: string;
  try {
    root = resolveInstallRoot(installPath, platform);
  } catch (err) {
    if (!(err instanceof ConfigStorageError)) throw err;
    return [
      {
        code: SERVER_WARNING_CODE.INSTALL_PATH_MISSING,
        message: `The install folder "${installPath}" does not exist yet.`,
      },
    ];
  }

  const exeName = serverExecutableName(platform);
  const exe = safeStat(getPlatformPathImpl(platform).join(root, exeName));
  if (exe.exists && exe.stat.isFile()) return [];
  return [
    {
      code: SERVER_WARNING_CODE.SERVER_EXECUTABLE_MISSING,
      message: `The install folder "${installPath}" has no ${exeName} yet.`,
    },
  ];
}
