import {
  STEAM_STORAGE_DANGER_FREE_BYTES,
  STEAM_STORAGE_WARNING_FREE_BYTES,
  type SteamSettingsDto,
  type UpdateSteamSettingsDto,
} from '@aegis/api-contracts';
import type { ProgressBarVariant, SelectOption } from '@aegis/ui';
import { i18n } from '@aegis/web/core/i18n';

// Labels are getters, so they are read in the current language when rendered.
export const AUTH_MODE_OPTIONS: SelectOption[] = [
  {
    value: 'anonymous',
    get label() {
      return i18n.t('steam.auth.modes.anonymous');
    },
  },
  {
    value: 'account',
    get label() {
      return i18n.t('steam.auth.modes.account');
    },
  },
];

export const APP_ID_OPTIONS: SelectOption[] = [
  {
    value: '223350',
    get label() {
      return i18n.t('steam.appIds.stable');
    },
  },
  {
    value: '1042420',
    get label() {
      return i18n.t('steam.appIds.experimental');
    },
  },
];

export function resolveAccountErrors(
  authMode: 'anonymous' | 'account',
  username: string,
  password: string,
  hasPassword: boolean,
): Record<string, string> {
  if (authMode !== 'account') return {};
  const errors: Record<string, string> = {};
  if (!username.trim()) {
    errors.steamUsername = i18n.t('steam.auth.usernameRequired');
  }
  if (!hasPassword && !password.trim()) {
    errors.steamPassword = i18n.t('steam.auth.passwordRequired');
  }
  return errors;
}

export function resolveBranchPassword(
  useCustomBranch: boolean,
  hasBranchPassword: boolean,
  isChangingBranchPassword: boolean,
  branchPassword: string,
): string | null | undefined {
  if (!useCustomBranch) {
    return hasBranchPassword ? null : undefined;
  }
  if (!hasBranchPassword || isChangingBranchPassword) {
    if (branchPassword.trim()) {
      return branchPassword.trim();
    }
    if (isChangingBranchPassword && hasBranchPassword) {
      return null;
    }
  }
  return undefined;
}

export function resolveSteamPassword(
  authMode: 'anonymous' | 'account',
  hasPassword: boolean,
  isChangingPassword: boolean,
  steamPassword: string,
): string | undefined {
  if (authMode !== 'account') return undefined;
  if ((isChangingPassword || !hasPassword) && steamPassword.trim()) {
    return steamPassword.trim();
  }
  return undefined;
}

export function resolveSteamWebApiKeyPayload(
  clearApiKeyOnSave: boolean,
  steamWebApiKey: string,
): string | null | undefined {
  if (clearApiKeyOnSave) {
    return null;
  }
  const trimmed = steamWebApiKey.trim();
  return trimmed ? trimmed : undefined;
}

/** A path is sent only when the admin changed it; an emptied field clears it with `null`. */
export function resolvePathPayload(
  value: string,
  stored: string | null,
): string | null | undefined {
  const trimmed = value.trim();
  if (trimmed === (stored ?? '')) return undefined;
  return trimmed || null;
}

export interface SteamFormValues extends Record<string, unknown> {
  authMode: 'anonymous' | 'account';
  steamUsername: string;
  steamPassword: string;
  isChangingPassword: boolean;
  steamCmdPath: string;
  steamWorkshopPath: string;
  steamMetaPath: string;
  gameServerAppId: number;
  workshopAppId: number;
  useCustomBranch: boolean;
  branch: string;
  branchPassword: string;
  isChangingBranchPassword: boolean;
  steamWebApiKey: string;
  clearApiKeyOnSave: boolean;
}

export function toSteamFormValues(settings: SteamSettingsDto): SteamFormValues {
  return {
    authMode: settings.authMode,
    steamUsername: settings.steamUsername || '',
    steamPassword: '',
    isChangingPassword: false,
    steamCmdPath: settings.steamCmdPath ?? '',
    steamWorkshopPath: settings.steamWorkshopPath ?? '',
    steamMetaPath: settings.steamMetaPath ?? '',
    gameServerAppId: settings.gameServerAppId,
    workshopAppId: settings.workshopAppId,
    useCustomBranch: settings.branch !== 'public' || settings.hasBranchPassword,
    branch: settings.branch,
    branchPassword: '',
    isChangingBranchPassword: false,
    steamWebApiKey: '',
    clearApiKeyOnSave: false,
  };
}

/** The update DTO a save would send; also the basis for change detection. */
export function buildSteamSettingsDto(
  values: SteamFormValues,
  settings: SteamSettingsDto,
): UpdateSteamSettingsDto {
  const steamPassword = resolveSteamPassword(
    values.authMode,
    settings.hasPassword,
    values.isChangingPassword,
    values.steamPassword,
  );
  const branchPassword = resolveBranchPassword(
    values.useCustomBranch,
    settings.hasBranchPassword,
    values.isChangingBranchPassword,
    values.branchPassword,
  );
  const steamWebApiKey = resolveSteamWebApiKeyPayload(
    values.clearApiKeyOnSave,
    values.steamWebApiKey,
  );
  const steamCmdPath = resolvePathPayload(values.steamCmdPath, settings.steamCmdPath);
  const steamWorkshopPath = resolvePathPayload(
    values.steamWorkshopPath,
    settings.steamWorkshopPath,
  );
  const steamMetaPath = resolvePathPayload(values.steamMetaPath, settings.steamMetaPath);
  return {
    authMode: values.authMode,
    ...(steamCmdPath !== undefined && { steamCmdPath }),
    ...(steamWorkshopPath !== undefined && { steamWorkshopPath }),
    ...(steamMetaPath !== undefined && { steamMetaPath }),
    gameServerAppId: values.gameServerAppId,
    workshopAppId: values.workshopAppId,
    branch: values.useCustomBranch ? values.branch.trim() || 'public' : 'public',
    steamUsername: values.authMode === 'account' ? values.steamUsername.trim() : null,
    ...(steamPassword !== undefined && { steamPassword }),
    ...(branchPassword !== undefined && { branchPassword }),
    ...(steamWebApiKey !== undefined && { steamWebApiKey }),
  };
}

export function resolveStorageVariant(freeBytes: number): ProgressBarVariant {
  if (freeBytes < STEAM_STORAGE_DANGER_FREE_BYTES) {
    return 'danger';
  }
  if (freeBytes <= STEAM_STORAGE_WARNING_FREE_BYTES) {
    return 'warning';
  }
  return 'success';
}
