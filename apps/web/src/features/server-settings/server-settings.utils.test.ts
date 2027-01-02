import { describe, expect, it } from 'vitest';

import {
  EMPTY_LAUNCH_OPTIONS,
  PORT_RANGE_MESSAGE,
  type ServerDetailDto,
} from '@aegis/api-contracts';

import {
  buildUpdateServerPayload,
  normalizeServerSettings,
  type ServerSettingsValidationInput,
  type ServerSettingsValues,
  toServerSettingsValues,
  validateServerSettingsForm,
} from './server-settings.utils';

const detail: ServerDetailDto = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'DayZ Namalsk',
  description: 'Namalsk survival server',
  status: 'stopped',
  gamePort: 2402,
  queryPort: 27018,
  rconPort: 2410,
  isDefault: false,
  lastExit: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  installPath: 'C:\\DayZServer\\Namalsk',
  profilePath: 'profiles',
  missionPath: 'mpmissions\\dayzOffline.namalsk',
  launchOptions: { ...EMPTY_LAUNCH_OPTIONS, cpuCount: 4, doLogs: true },
  runtime: null,
  pendingStop: null,
  restartRequested: false,
  hostTimeZone: 'UTC',
  autoRestart: false,
  startWithAegis: false,
  maxPlayers: 60,
  rconIp: '127.0.0.1',
  publicAddress: null,
  playerMessageLanguage: 'en-US',
  playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
  rconPassword: 'current-rcon-secret',
};

const validInput: ServerSettingsValidationInput = {
  name: 'DayZ Namalsk',
  rconPassword: 'secret1',
  isServerLocked: false,
  installPath: 'C:\\DayZServer',
  gamePort: 2402,
  queryPort: 27018,
  rconPort: 2410,
  rconIp: '127.0.0.1',
  publicAddress: '',
};

describe('validateServerSettingsForm', () => {
  it('accepts a valid form', () => {
    expect(validateServerSettingsForm(validInput)).toEqual({});
  });

  it('returns no errors when the server is locked, even for invalid input', () => {
    const errors = validateServerSettingsForm({
      ...validInput,
      isServerLocked: true,
      name: '',
      installPath: '',
      gamePort: 0,
    });
    expect(errors).toEqual({});
  });

  it.each([false, true])('refuses a public address with a port (locked: %s)', isServerLocked => {
    const errors = validateServerSettingsForm({
      ...validInput,
      isServerLocked,
      publicAddress: 'play.example.com:2302',
    });
    expect(errors.publicAddress).toBe(
      'Public address must be an IPv4 address or a host name, without a port',
    );
  });

  it('requires a name', () => {
    expect(validateServerSettingsForm({ ...validInput, name: '   ' }).name).toBe(
      'Server name is required.',
    );
  });

  it('reports a schema message for an invalid name', () => {
    const name = validateServerSettingsForm({ ...validInput, name: 'x'.repeat(500) }).name;
    expect(name).toBeTruthy();
    expect(name).not.toBe('Server name is required.');
  });

  it('requires an installation path', () => {
    expect(validateServerSettingsForm({ ...validInput, installPath: '  ' }).installPath).toBe(
      'Installation path is required.',
    );
  });

  it('rejects a game port above the range', () => {
    expect(validateServerSettingsForm({ ...validInput, gamePort: 70000 }).gamePort).toBe(
      PORT_RANGE_MESSAGE,
    );
  });

  it('rejects an RCON port below the range', () => {
    expect(validateServerSettingsForm({ ...validInput, rconPort: 0 }).rconPort).toBe(
      PORT_RANGE_MESSAGE,
    );
  });

  it('requires distinct ports', () => {
    const errors = validateServerSettingsForm({ ...validInput, rconPort: 2402 });
    expect(errors.gamePort).toBe('Game port, query port, and RCON port must all be distinct.');
  });

  it('requires the query port to differ from the RCON port', () => {
    const errors = validateServerSettingsForm({ ...validInput, rconPort: 27018 });
    expect(errors.gamePort).toBe('Game port, query port, and RCON port must all be distinct.');
  });

  it('rejects an invalid RCON IP', () => {
    expect(validateServerSettingsForm({ ...validInput, rconIp: 'not an ip' }).rconIp).toBeTruthy();
  });

  it('rejects a too short RCON password', () => {
    expect(
      validateServerSettingsForm({ ...validInput, rconPassword: 'a' }).rconPassword,
    ).toBeTruthy();
  });

  it('skips the RCON password schema when the password is empty', () => {
    expect(
      validateServerSettingsForm({ ...validInput, rconPassword: '' }).rconPassword,
    ).toBeUndefined();
  });
});

describe('toServerSettingsValues', () => {
  it('maps the detail to form values', () => {
    const values = toServerSettingsValues(detail);
    expect(values).toMatchObject({
      name: 'DayZ Namalsk',
      description: 'Namalsk survival server',
      gamePort: 2402,
      rconPort: 2410,
      rconIp: '127.0.0.1',
      publicAddress: '',
      rconPassword: 'current-rcon-secret',
      installPath: 'C:\\DayZServer\\Namalsk',
      missionPath: 'mpmissions\\dayzOffline.namalsk',
      isDefault: false,
    });
    expect(values.launchOptions).toMatchObject({ cpuCount: '4', doLogs: true });
  });

  it('turns null description and RCON password into empty strings', () => {
    const values = toServerSettingsValues({ ...detail, description: null, rconPassword: null });
    expect(values.description).toBe('');
    expect(values.rconPassword).toBe('');
  });
});

describe('normalizeServerSettings', () => {
  const base = toServerSettingsValues(detail);

  it('trims text and turns an empty description and password into null', () => {
    const result = normalizeServerSettings({
      ...base,
      name: '  Name  ',
      description: '   ',
      rconPassword: '',
      installPath: ' C:\\X ',
      rconIp: ' 192.0.2.1 ',
    });
    expect(result).toMatchObject({
      name: 'Name',
      description: null,
      rconPassword: null,
      installPath: 'C:\\X',
      rconIp: '192.0.2.1',
    });
  });

  it('converts the mission path to forward slashes', () => {
    expect(
      normalizeServerSettings({ ...base, missionPath: ' mpmissions\\a\\b ' }).missionPath,
    ).toBe('mpmissions/a/b');
  });

  it('converts ports to numbers', () => {
    const result = normalizeServerSettings({
      ...base,
      gamePort: '2402' as unknown as number,
    });
    expect(result.gamePort).toBe(2402);
  });
});

const replacement = 'brand-new1'.toString();

describe('buildUpdateServerPayload', () => {
  const base: ServerSettingsValues = toServerSettingsValues(detail);

  it('sends only description and isDefault when the server is locked', () => {
    const payload = buildUpdateServerPayload(
      { ...base, description: 'New', isDefault: true, name: 'Changed', gamePort: 9999 },
      detail,
      true,
    );
    expect(payload).toEqual({
      description: 'New',
      publicAddress: null,
      playerMessageLanguage: 'en-US',
      isDefault: true,
    });
  });

  it.each([true, false])('sends no player warning times (server locked: %s)', isLocked => {
    const payload = buildUpdateServerPayload({ ...base, description: 'New' }, detail, isLocked);

    expect(payload).not.toHaveProperty('playerWarningMinutes');
  });

  it('sends a null description when it is empty', () => {
    const payload = buildUpdateServerPayload({ ...base, description: '  ' }, detail, true);
    expect(payload.description).toBeNull();
  });

  it('sends the normalized editable fields when unlocked', () => {
    const payload = buildUpdateServerPayload(
      {
        ...base,
        name: ' Renamed ',
        gamePort: 2500,
        rconPort: 2511,
        rconIp: ' 192.0.2.2 ',
        publicAddress: ' play.example.com ',
        installPath: ' D:\\Dayz ',
        missionPath: ' mpmissions\\x ',
      },
      detail,
      false,
    );
    expect(payload).toMatchObject({
      name: 'Renamed',
      gamePort: 2500,
      rconPort: 2511,
      rconIp: '192.0.2.2',
      publicAddress: 'play.example.com',
      installPath: 'D:\\Dayz',
      missionPath: 'mpmissions\\x',
      description: 'Namalsk survival server',
      isDefault: false,
    });
    expect(payload.launchOptions).toMatchObject({ cpuCount: 4, doLogs: true });
  });

  it('omits the mission path when the trimmed value is empty', () => {
    const payload = buildUpdateServerPayload({ ...base, missionPath: '   ' }, detail, false);
    expect('missionPath' in payload).toBe(false);
  });

  it('omits the RCON password when it equals the stored one', () => {
    const payload = buildUpdateServerPayload(base, detail, false);
    expect('rconPassword' in payload).toBe(false);
  });

  it('sends a changed RCON password', () => {
    const payload = buildUpdateServerPayload({ ...base, rconPassword: replacement }, detail, false);
    expect(payload.rconPassword).toBe(replacement);
  });

  it('sends null when the RCON password is cleared', () => {
    const payload = buildUpdateServerPayload({ ...base, rconPassword: '' }, detail, false);
    expect(payload.rconPassword).toBeNull();
  });

  it('omits an empty RCON password when none is stored', () => {
    const noPassword = { ...detail, rconPassword: null };
    const payload = buildUpdateServerPayload(toServerSettingsValues(noPassword), noPassword, false);
    expect('rconPassword' in payload).toBe(false);
  });
});
