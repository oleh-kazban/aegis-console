import {
  PORT_RANGE_MESSAGE,
  portSchema,
  rconIpSchema,
  rconPasswordSchema,
  type ServerDetailDto,
  serverNameSchema,
  type UpdateServerDto,
} from '@aegis/api-contracts';

import {
  type LaunchOptionsFormState,
  toLaunchOptionsDto,
  toLaunchOptionsFormState,
} from './components/launch-options/launch-options.utils';

export interface ServerSettingsValidationInput {
  name: string;
  rconPassword: string;
  isServerLocked: boolean;
  installPath: string;
  gamePort: number;
  queryPort: number;
  rconPort: number;
  rconIp: string;
}

function validateNetworkAndPaths(
  input: ServerSettingsValidationInput,
  errors: Record<string, string>,
): void {
  if (!input.installPath.trim()) {
    errors.installPath = 'Installation path is required.';
  }
  if (!portSchema.safeParse(input.gamePort).success) {
    errors.gamePort = PORT_RANGE_MESSAGE;
  }
  if (!portSchema.safeParse(input.rconPort).success) {
    errors.rconPort = PORT_RANGE_MESSAGE;
  }
  if (
    input.gamePort === input.queryPort ||
    input.gamePort === input.rconPort ||
    input.queryPort === input.rconPort
  ) {
    errors.gamePort = 'Game port, query port, and RCON port must all be distinct.';
  }
  const rconIpResult = rconIpSchema.safeParse(input.rconIp.trim());
  if (!rconIpResult.success) {
    errors.rconIp = rconIpResult.error.issues[0].message;
  }
}

export function validateServerSettingsForm(
  input: ServerSettingsValidationInput,
): Record<string, string> {
  if (input.isServerLocked) {
    return {};
  }

  const errors: Record<string, string> = {};
  if (!input.name.trim()) {
    errors.name = 'Server name is required.';
  } else {
    const nameResult = serverNameSchema.safeParse(input.name.trim());
    if (!nameResult.success) {
      errors.name = nameResult.error.issues[0].message;
    }
  }

  validateNetworkAndPaths(input, errors);

  if (input.rconPassword.length > 0) {
    const rconResult = rconPasswordSchema.safeParse(input.rconPassword);
    if (!rconResult.success) {
      errors.rconPassword = rconResult.error.issues[0].message;
    }
  }

  return errors;
}

export interface ServerSettingsValues extends Record<string, unknown> {
  name: string;
  description: string;
  gamePort: number;
  rconPort: number;
  rconIp: string;
  rconPassword: string;
  installPath: string;
  missionPath: string;
  launchOptions: LaunchOptionsFormState;
  isDefault: boolean;
}

export function toServerSettingsValues(detail: ServerDetailDto): ServerSettingsValues {
  return {
    name: detail.name,
    description: detail.description ?? '',
    gamePort: detail.gamePort,
    rconPort: detail.rconPort,
    rconIp: detail.rconIp,
    rconPassword: detail.rconPassword ?? '',
    installPath: detail.installPath,
    missionPath: detail.missionPath,
    launchOptions: toLaunchOptionsFormState(detail.launchOptions),
    isDefault: detail.isDefault,
  };
}

/** Normalisation applied on save; also the basis for change detection. */
export function normalizeServerSettings(values: ServerSettingsValues) {
  return {
    name: values.name.trim(),
    description: values.description.trim() || null,
    gamePort: Number(values.gamePort),
    rconPort: Number(values.rconPort),
    rconIp: values.rconIp.trim(),
    rconPassword: values.rconPassword || null,
    installPath: values.installPath.trim(),
    missionPath: values.missionPath.trim().replaceAll('\\', '/'),
    launchOptions: toLaunchOptionsDto(values.launchOptions),
    isDefault: values.isDefault,
  };
}

export function buildUpdateServerPayload(
  values: ServerSettingsValues,
  detail: ServerDetailDto,
  isServerLocked: boolean,
): UpdateServerDto {
  const normalized = normalizeServerSettings(values);
  const payload: UpdateServerDto = {
    description: normalized.description,
    isDefault: values.isDefault,
  };

  if (!isServerLocked) {
    payload.name = normalized.name;
    payload.gamePort = normalized.gamePort;
    payload.rconPort = normalized.rconPort;
    payload.rconIp = normalized.rconIp;
    payload.installPath = normalized.installPath;
    const trimmedMission = values.missionPath.trim();
    if (trimmedMission) {
      payload.missionPath = trimmedMission;
    }
    payload.launchOptions = normalized.launchOptions;

    if (normalized.rconPassword !== (detail.rconPassword ?? null)) {
      payload.rconPassword = normalized.rconPassword;
    }
  }

  return payload;
}
