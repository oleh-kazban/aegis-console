import { analyzeServerConfig, extractProjection, readIntegerSetting } from '@aegis/dayz-config';

import { ConfigStorageError } from './config-atomic-writer';
import {
  type DecodedConfigFile,
  readServerDzConfig,
  resolveInstallRoot,
} from './server-dz-config.service';
import { findFirstValidMissionTemplate } from './server-fs-inspector.service';

export const DEFAULT_PROFILE_PATH = 'profiles';
export const DEFAULT_MISSION_PATH = 'mpmissions/dayzOffline.chernarusplus';

export interface DiskCreationDefaults {
  explicitQueryPort: number | null;
  maxPlayers: number | null;
  missionTemplate: string | null;
  discoveredMissionPath: string | null;
}

const EMPTY_DISK_DEFAULTS: DiskCreationDefaults = {
  explicitQueryPort: null,
  maxPlayers: null,
  missionTemplate: null,
  discoveredMissionPath: null,
};

/**
 * Best-effort read of an existing installation so a new server adopts its serverDZ.cfg values.
 * Any unsafe or unreadable path simply yields no defaults; creation itself never fails here.
 */
export function readDiskCreationDefaults(
  installPath: string,
  platform: NodeJS.Platform,
): DiskCreationDefaults {
  let installReal: string;
  try {
    installReal = resolveInstallRoot(installPath, platform);
  } catch (err) {
    if (err instanceof ConfigStorageError) {
      return EMPTY_DISK_DEFAULTS;
    }
    throw err;
  }

  const firstMission = findFirstValidMissionTemplate(installReal, platform);
  const discoveredMissionPath = firstMission ? `mpmissions/${firstMission}` : null;

  let config: DecodedConfigFile | null;
  try {
    config = readServerDzConfig(installReal, platform);
  } catch (err) {
    if (!(err instanceof ConfigStorageError)) {
      throw err;
    }
    config = null;
  }
  if (!config) {
    return { ...EMPTY_DISK_DEFAULTS, discoveredMissionPath };
  }

  const { document } = analyzeServerConfig(config.lf);
  const projection = extractProjection(document);
  return {
    explicitQueryPort: readIntegerSetting(document.entries, 'steamQueryPort'),
    maxPlayers: projection.maxPlayers,
    missionTemplate: projection.missionTemplate,
    discoveredMissionPath,
  };
}
