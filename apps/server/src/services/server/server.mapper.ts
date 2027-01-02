import {
  createServerResponseSchema,
  serverDetailSchema,
  serverSummarySchema,
  type ServerWarningDto,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import { toIso } from '../../utils/iso-date';
import { ServiceError } from '../service-error';

import { readLaunchOptions } from './launch-command.service';
import { toServerLastExit, toServerPendingStop, toServerRuntime } from './server-lifecycle.service';
import { decryptServerSecrets } from './server-secrets';

export function toServerSummaryDto(s: Server) {
  return serverSummarySchema.parse({
    id: s.id,
    name: s.name,
    description: s.description,
    status: s.status,
    gamePort: s.gamePort,
    queryPort: s.queryPort,
    rconPort: s.rconPort,
    isDefault: s.isDefault,
    lastExit: toServerLastExit(s),
    autoStartProblem: s.autoStartProblem,
    createdAt: toIso(s.createdAt),
    updatedAt: toIso(s.updatedAt),
  });
}

export function toServerDetailDto(s: Server, warnings?: ServerWarningDto[]) {
  const decrypted = decryptServerSecrets(s);
  if (!decrypted.ok) {
    throw new ServiceError(500, decrypted.errorCode, decrypted.message);
  }

  const detail = {
    id: s.id,
    name: s.name,
    description: s.description,
    status: s.status,
    gamePort: s.gamePort,
    queryPort: s.queryPort,
    rconPort: s.rconPort,
    rconIp: s.rconIp,
    publicAddress: s.publicAddress,
    playerMessageLanguage: s.playerMessageLanguage,
    playerWarningMinutes: s.playerWarningMinutes,
    maxPlayers: s.maxPlayers,
    rconPassword: decrypted.secrets.rconPassword,
    isDefault: s.isDefault,
    installPath: s.installPath,
    profilePath: s.profilePath,
    missionPath: s.missionPath,
    launchOptions: readLaunchOptions(s),
    runtime: toServerRuntime(s),
    pendingStop: toServerPendingStop(s),
    restartRequested: s.restartRequested,
    autoRestart: s.autoRestart,
    startWithAegis: s.startWithAegis,
    autoStartProblem: s.autoStartProblem,
    hostTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    lastExit: toServerLastExit(s),
    createdAt: toIso(s.createdAt),
    updatedAt: toIso(s.updatedAt),
  };
  return warnings
    ? createServerResponseSchema.parse({ ...detail, warnings })
    : serverDetailSchema.parse(detail);
}
