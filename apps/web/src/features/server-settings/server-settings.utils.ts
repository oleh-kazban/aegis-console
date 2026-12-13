import {
  type AppLocale,
  portSchema,
  publicAddressSchema,
  rconIpSchema,
  rconPasswordSchema,
  type ServerDetailDto,
  serverNameSchema,
  type UpdateServerDto,
} from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

import {
  type LaunchOptionsFormState,
  toLaunchOptionsDto,
  toLaunchOptionsFormState,
} from './components/launch-options/launch-options.utils';
import { portRangeMessage, translateServerIssue } from './server-validation-messages';

export interface ServerSettingsValidationInput {
  name: string;
  rconPassword: string;
  isServerLocked: boolean;
  installPath: string;
  gamePort: number;
  queryPort: number;
  rconPort: number;
  rconIp: string;
  publicAddress: string;
}

function validateNetworkAndPaths(
  input: ServerSettingsValidationInput,
  errors: Record<string, string>,
): void {
  if (!input.installPath.trim()) {
    errors.installPath = i18n.t('serverSettings.validation.installPathRequired');
  }
  if (!portSchema.safeParse(input.gamePort).success) {
    errors.gamePort = portRangeMessage();
  }
  if (!portSchema.safeParse(input.rconPort).success) {
    errors.rconPort = portRangeMessage();
  }
  if (
    input.gamePort === input.queryPort ||
    input.gamePort === input.rconPort ||
    input.queryPort === input.rconPort
  ) {
    errors.gamePort = i18n.t('serverSettings.validation.portsDistinct');
  }
  const rconIpResult = rconIpSchema.safeParse(input.rconIp.trim());
  if (!rconIpResult.success) {
    errors.rconIp = translateServerIssue(rconIpResult.error.issues[0], 'rconIp');
  }
}

export function validateServerSettingsForm(
  input: ServerSettingsValidationInput,
): Record<string, string> {
  const errors: Record<string, string> = {};
  // Editable while the server runs, so it is checked before the locked fields are skipped.
  const publicAddress = input.publicAddress.trim();
  const addressResult = publicAddressSchema.safeParse(publicAddress);
  if (publicAddress && !addressResult.success) {
    errors.publicAddress = translateServerIssue(addressResult.error.issues[0], 'publicAddress');
  }

  if (input.isServerLocked) {
    return errors;
  }

  if (!input.name.trim()) {
    errors.name = i18n.t('serverSettings.validation.nameRequired');
  } else {
    const nameResult = serverNameSchema.safeParse(input.name.trim());
    if (!nameResult.success) {
      errors.name = translateServerIssue(nameResult.error.issues[0], 'name');
    }
  }

  validateNetworkAndPaths(input, errors);

  if (input.rconPassword.length > 0) {
    const rconResult = rconPasswordSchema.safeParse(input.rconPassword);
    if (!rconResult.success) {
      errors.rconPassword = translateServerIssue(rconResult.error.issues[0], 'rconPassword');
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
  publicAddress: string;
  playerMessageLanguage: AppLocale;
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
    publicAddress: detail.publicAddress ?? '',
    playerMessageLanguage: detail.playerMessageLanguage,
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
    publicAddress: values.publicAddress.trim() || null,
    playerMessageLanguage: values.playerMessageLanguage,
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
    publicAddress: normalized.publicAddress,
    playerMessageLanguage: normalized.playerMessageLanguage,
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
