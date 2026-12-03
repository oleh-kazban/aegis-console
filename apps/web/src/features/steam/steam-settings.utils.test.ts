import { describe, expect, it } from 'vitest';

import {
  STEAM_STORAGE_DANGER_FREE_BYTES,
  STEAM_STORAGE_WARNING_FREE_BYTES,
  type SteamSettingsDto,
} from '@aegis/api-contracts';

import {
  APP_ID_OPTIONS,
  AUTH_MODE_OPTIONS,
  buildSteamSettingsDto,
  resolveAccountErrors,
  resolveBranchPassword,
  resolveSteamPassword,
  resolveSteamWebApiKeyPayload,
  resolveStorageVariant,
  toSteamFormValues,
} from './steam-settings.utils';

const settings: SteamSettingsDto = {
  id: 'default',
  steamCmdPath: 'C:\\steamcmd\\steamcmd.exe',
  steamWorkshopPath: 'C:\\ws',
  steamMetaPath: 'C:\\meta',
  authMode: 'anonymous',
  steamUsername: null,
  hasPassword: false,
  gameServerAppId: 223350,
  workshopAppId: 221100,
  branch: 'public',
  hasBranchPassword: false,
  hasSteamWebApiKey: false,
  sessionStatus: 'UNAUTHENTICATED',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('option lists', () => {
  it('lists the two auth modes', () => {
    expect(AUTH_MODE_OPTIONS.map(o => o.value)).toEqual(['anonymous', 'account']);
  });

  it('lists the two game server app ids', () => {
    expect(APP_ID_OPTIONS.map(o => o.value)).toEqual(['223350', '1042420']);
  });
});

describe('toSteamFormValues', () => {
  it('copies settings and blanks secrets and transient flags', () => {
    expect(toSteamFormValues({ ...settings, steamUsername: 'op' })).toEqual({
      authMode: 'anonymous',
      steamUsername: 'op',
      steamPassword: '',
      isChangingPassword: false,
      steamCmdPath: settings.steamCmdPath,
      steamWorkshopPath: settings.steamWorkshopPath,
      steamMetaPath: settings.steamMetaPath,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      useCustomBranch: false,
      branch: 'public',
      branchPassword: '',
      isChangingBranchPassword: false,
      steamWebApiKey: '',
      clearApiKeyOnSave: false,
    });
  });

  it('turns a null username into an empty string', () => {
    expect(toSteamFormValues(settings).steamUsername).toBe('');
  });

  it('enables the custom branch for a non-public branch', () => {
    expect(toSteamFormValues({ ...settings, branch: 'experimental' }).useCustomBranch).toBe(true);
  });

  it('enables the custom branch when a branch password is stored', () => {
    expect(toSteamFormValues({ ...settings, hasBranchPassword: true }).useCustomBranch).toBe(true);
  });
});

describe('resolveAccountErrors', () => {
  it('returns no errors in anonymous mode', () => {
    expect(resolveAccountErrors('anonymous', '', '', false)).toEqual({});
  });

  it('requires a username and a password in account mode', () => {
    expect(resolveAccountErrors('account', '', '', false)).toEqual({
      steamUsername: 'Steam username is required for dedicated account mode',
      steamPassword: 'Password is required when configuring a dedicated Steam account',
    });
  });

  it('treats a whitespace-only username and password as empty', () => {
    expect(Object.keys(resolveAccountErrors('account', '   ', '   ', false))).toEqual([
      'steamUsername',
      'steamPassword',
    ]);
  });

  it('does not require a password when one is stored', () => {
    expect(resolveAccountErrors('account', 'op', '', true)).toEqual({});
  });

  it('accepts a username and a new password', () => {
    expect(resolveAccountErrors('account', 'op', 'pw', false)).toEqual({});
  });
});

describe('resolveBranchPassword', () => {
  it('is null when the custom branch is off and a password was stored', () => {
    expect(resolveBranchPassword(false, true, false, '')).toBeNull();
  });

  it('is undefined when the custom branch is off and nothing was stored', () => {
    expect(resolveBranchPassword(false, false, false, 'x')).toBeUndefined();
  });

  it('sends a trimmed new password when none is stored', () => {
    expect(resolveBranchPassword(true, false, false, '  pw  ')).toBe('pw');
  });

  it('is undefined when none is stored and the field is blank', () => {
    expect(resolveBranchPassword(true, false, false, '   ')).toBeUndefined();
  });

  it('keeps the stored password (undefined) when not changing it', () => {
    expect(resolveBranchPassword(true, true, false, 'ignored')).toBeUndefined();
  });

  it('sends a trimmed replacement when changing a stored password', () => {
    expect(resolveBranchPassword(true, true, true, ' new ')).toBe('new');
  });

  it('clears the stored password (null) when changing it to blank', () => {
    expect(resolveBranchPassword(true, true, true, '  ')).toBeNull();
  });
});

describe('resolveSteamPassword', () => {
  it('is undefined in anonymous mode', () => {
    expect(resolveSteamPassword('anonymous', false, false, 'pw')).toBeUndefined();
  });

  it('sends a trimmed password when none is stored', () => {
    expect(resolveSteamPassword('account', false, false, ' pw ')).toBe('pw');
  });

  it('is undefined for a blank password', () => {
    expect(resolveSteamPassword('account', false, false, '  ')).toBeUndefined();
  });

  it('keeps a stored password unless changing it', () => {
    expect(resolveSteamPassword('account', true, false, 'pw')).toBeUndefined();
  });

  it('sends the new password when changing a stored one', () => {
    expect(resolveSteamPassword('account', true, true, 'pw')).toBe('pw');
  });

  it('is undefined when changing a stored one with a blank value', () => {
    expect(resolveSteamPassword('account', true, true, '')).toBeUndefined();
  });
});

describe('resolveSteamWebApiKeyPayload', () => {
  it('is null when clearing, even with text in the field', () => {
    expect(resolveSteamWebApiKeyPayload(true, 'KEY')).toBeNull();
  });

  it('sends the trimmed key', () => {
    expect(resolveSteamWebApiKeyPayload(false, ' KEY ')).toBe('KEY');
  });

  it('is undefined for a blank key', () => {
    expect(resolveSteamWebApiKeyPayload(false, '   ')).toBeUndefined();
  });
});

describe('buildSteamSettingsDto', () => {
  it('trims paths and omits unset secrets', () => {
    const values = {
      ...toSteamFormValues(settings),
      steamCmdPath: '  C:\\a  ',
      steamWorkshopPath: ' C:\\b ',
      steamMetaPath: ' C:\\c ',
    };
    const dto = buildSteamSettingsDto(values, settings);
    expect(dto).toEqual({
      authMode: 'anonymous',
      steamCmdPath: 'C:\\a',
      steamWorkshopPath: 'C:\\b',
      steamMetaPath: 'C:\\c',
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      steamUsername: null,
    });
    expect(dto).not.toHaveProperty('steamPassword');
    expect(dto).not.toHaveProperty('branchPassword');
    expect(dto).not.toHaveProperty('steamWebApiKey');
  });

  it('sends the trimmed username and password in account mode', () => {
    const values = {
      ...toSteamFormValues(settings),
      authMode: 'account' as const,
      steamUsername: ' op ',
      steamPassword: ' pw ',
    };
    const dto = buildSteamSettingsDto(values, settings);
    expect(dto.steamUsername).toBe('op');
    expect(dto.steamPassword).toBe('pw');
  });

  it('uses the custom branch trimmed, falling back to public when blank', () => {
    const base = { ...toSteamFormValues(settings), useCustomBranch: true };
    expect(buildSteamSettingsDto({ ...base, branch: ' exp ' }, settings).branch).toBe('exp');
    expect(buildSteamSettingsDto({ ...base, branch: '  ' }, settings).branch).toBe('public');
  });

  it('forces branch public and a null branch password when the custom branch is off and one is stored', () => {
    const stored = { ...settings, branch: 'exp', hasBranchPassword: true };
    const values = { ...toSteamFormValues(stored), useCustomBranch: false };
    const dto = buildSteamSettingsDto(values, stored);
    expect(dto.branch).toBe('public');
    expect(dto.branchPassword).toBeNull();
  });

  it('does not send a branch password when the custom branch is off and none is stored', () => {
    const values = { ...toSteamFormValues(settings), branch: 'exp', useCustomBranch: false };
    const dto = buildSteamSettingsDto(values, settings);
    expect(dto.branch).toBe('public');
    expect(dto).not.toHaveProperty('branchPassword');
  });

  it('sends a null api key when clearing and the trimmed key otherwise', () => {
    const base = toSteamFormValues(settings);
    expect(
      buildSteamSettingsDto({ ...base, clearApiKeyOnSave: true }, settings).steamWebApiKey,
    ).toBeNull();
    expect(buildSteamSettingsDto({ ...base, steamWebApiKey: ' K ' }, settings).steamWebApiKey).toBe(
      'K',
    );
  });
});

describe('resolveStorageVariant', () => {
  it('is danger below the danger threshold', () => {
    expect(resolveStorageVariant(STEAM_STORAGE_DANGER_FREE_BYTES - 1)).toBe('danger');
  });

  it('is warning at the danger threshold', () => {
    expect(resolveStorageVariant(STEAM_STORAGE_DANGER_FREE_BYTES)).toBe('warning');
  });

  it('is warning at the warning threshold', () => {
    expect(resolveStorageVariant(STEAM_STORAGE_WARNING_FREE_BYTES)).toBe('warning');
  });

  it('is success above the warning threshold', () => {
    expect(resolveStorageVariant(STEAM_STORAGE_WARNING_FREE_BYTES + 1)).toBe('success');
  });
});
