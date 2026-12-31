import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  encryptVaultSecret,
  initDatabase,
  resolveVaultKey,
  steamSettings,
  verifyVaultKey,
} from '@aegis/database';

import { ServiceError } from '../service-error';

import type { SteamPathService } from './steam-path.service';
import type { SteamRunnerService } from './steam-runner.service';
import { SteamSettingsService } from './steam-settings.service';

// The vault is the process boundary: the real key lives on disk or in the environment.
vi.mock('@aegis/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/database')>()),
  resolveVaultKey: vi.fn(),
  verifyVaultKey: vi.fn(),
  encryptVaultSecret: vi.fn(),
}));

const VAULT_KEY = Buffer.alloc(32, 7);
// Absolute on both Windows and Linux; clear, login and diagnostics refuse an unset path.
const STEAMCMD = '/opt/steamcmd/steamcmd.sh';
const CHALLENGE_ID = 'c8273645-1234-4567-89ab-cdef01234567';

async function rejection(promise: Promise<unknown>): Promise<ServiceError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ServiceError) return err;
    throw err;
  }
  throw new Error('Expected a ServiceError, nothing was rejected');
}

function coded(message: string, errorCode?: string): Error {
  return Object.assign(new Error(message), { errorCode });
}

function codedWithoutMessage(errorCode: string): Error {
  return Object.assign(new Error('x'), { errorCode, message: undefined });
}

describe('SteamSettingsService', () => {
  let dbInstance: DatabaseInstance;
  let hub: { broadcast: ReturnType<typeof vi.fn> };
  let pathService: {
    validateSteamCmdPath: ReturnType<typeof vi.fn>;
    validateStoragePath: ReturnType<typeof vi.fn>;
    getVolumeCapacity: ReturnType<typeof vi.fn>;
  };
  let runner: {
    clearSessionTokens: ReturnType<typeof vi.fn>;
    spawnAuthenticatedLogin: ReturnType<typeof vi.fn>;
    submitChallengeOtp: ReturnType<typeof vi.fn>;
    abortChallenge: ReturnType<typeof vi.fn>;
    runDiagnostics: ReturnType<typeof vi.fn>;
  };

  const build = () =>
    new SteamSettingsService({
      db: dbInstance.db,
      hub,
      pathService: pathService as unknown as SteamPathService,
      runner: runner as unknown as SteamRunnerService,
    });

  const readRow = () =>
    dbInstance.db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get()!;

  const setRow = async (
    values: Partial<typeof steamSettings.$inferInsert>,
    service = build(),
  ): Promise<SteamSettingsService> => {
    await service.get(); // creates the default row
    dbInstance.db
      .update(steamSettings)
      .set({ steamCmdPath: STEAMCMD, ...values })
      .where(eq(steamSettings.id, 'default'))
      .run();
    return service;
  };

  const diagnosticsResult = (connectionSuccess: boolean | null) => ({
    success: connectionSuccess === true,
    steamCmdValid: true,
    steamCmdVersion: '1',
    workshopPathWritable: true,
    workshopFreeBytes: 1,
    metaPathWritable: true,
    metaFreeBytes: 1,
    connectionSuccess,
    latencyMs: connectionSuccess ? 10 : null,
    logs: [],
    timestamp: '2026-11-01T10:00:00.000Z',
  });

  beforeEach(() => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    hub = { broadcast: vi.fn() };
    pathService = {
      validateSteamCmdPath: vi.fn().mockResolvedValue({ valid: true }),
      validateStoragePath: vi.fn().mockResolvedValue({ valid: true }),
      getVolumeCapacity: vi.fn().mockResolvedValue(null),
    };
    runner = {
      clearSessionTokens: vi.fn().mockResolvedValue({ success: true, clearedCount: 2 }),
      spawnAuthenticatedLogin: vi.fn().mockResolvedValue(undefined),
      submitChallengeOtp: vi.fn(),
      abortChallenge: vi.fn(),
      runDiagnostics: vi.fn().mockResolvedValue(diagnosticsResult(true)),
    };
    vi.mocked(resolveVaultKey).mockReturnValue(VAULT_KEY);
    vi.mocked(verifyVaultKey).mockReturnValue(true);
    vi.mocked(encryptVaultSecret).mockImplementation(plain => `iv:tag:${plain}`);
  });

  afterEach(() => {
    dbInstance.close();
  });

  describe('update concurrency', () => {
    it('keeps both changes when two updates overlap during path validation', async () => {
      const service = await setRow({
        steamUsername: 'user',
        steamPasswordEncrypted: 'iv:tag:pw',
        branchPasswordEncrypted: 'iv:tag:bp',
        steamWebApiKeyEncrypted: 'iv:tag:key',
      });
      const before = readRow();
      const release: (() => void)[] = [];
      pathService.validateSteamCmdPath.mockImplementation(
        () => new Promise(resolve => release.push(() => resolve({ valid: true }))),
      );

      const a = service.update({ steamCmdPath: '/new/steamcmd' });
      const b = service.update({ branch: 'beta' });
      await new Promise(resolve => setTimeout(resolve, 0));
      release.forEach(fn => fn());
      await Promise.all([a, b]);

      const row = readRow();
      expect(row.steamCmdPath).toBe('/new/steamcmd');
      expect(row.branch).toBe('beta');
      expect(row.steamPasswordEncrypted).toBe(before.steamPasswordEncrypted);
      expect(row.branchPasswordEncrypted).toBe(before.branchPasswordEncrypted);
      expect(row.steamWebApiKeyEncrypted).toBe(before.steamWebApiKeyEncrypted);
    });
  });

  describe('get', () => {
    beforeEach(() => {
      // The migration seeds a host-platform row; remove it so get() takes the create path.
      dbInstance.db.delete(steamSettings).where(eq(steamSettings.id, 'default')).run();
    });

    it('creates the default row with all three paths unset when it is missing (AC-2)', async () => {
      const dto = await build().get();

      expect(dto).toMatchObject({
        id: 'default',
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
        authMode: 'anonymous',
        steamUsername: null,
        gameServerAppId: 223350,
        workshopAppId: 221100,
        branch: 'public',
        hasPassword: false,
        hasBranchPassword: false,
        hasSteamWebApiKey: false,
        sessionStatus: 'UNAUTHENTICATED',
      });
      expect(readRow()).toMatchObject({
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
      });
    });

    it.each(['win32', 'linux'] as const)('stores no guessed path on %s (AC-2)', async platform => {
      const original = process.platform;
      Object.defineProperty(process, 'platform', { value: platform });
      try {
        const dto = await build().get();

        expect([dto.steamCmdPath, dto.steamWorkshopPath, dto.steamMetaPath]).toEqual([
          null,
          null,
          null,
        ]);
      } finally {
        Object.defineProperty(process, 'platform', { value: original });
      }
    });

    it('reads the existing row instead of creating a second one', async () => {
      const service = await setRow({ branch: 'experimental' });

      const dto = await service.get();

      expect(dto.branch).toBe('experimental');
      expect(dbInstance.db.select().from(steamSettings).all()).toHaveLength(1);
    });

    it('reports the volume capacity of the workshop and meta paths', async () => {
      pathService.getVolumeCapacity.mockImplementation(async (p: string | null) =>
        p?.includes('workshop')
          ? { totalBytes: 500, freeBytes: 150 }
          : { totalBytes: 250, freeBytes: 80 },
      );

      const dto = await (
        await setRow({
          steamWorkshopPath: '/var/dayz/workshop',
          steamMetaPath: '/var/dayz/steamapps',
        })
      ).get();

      expect(dto.storageStats).toEqual({
        workshop: { totalBytes: 500, freeBytes: 150 },
        meta: { totalBytes: 250, freeBytes: 80 },
      });
      expect(pathService.getVolumeCapacity).toHaveBeenCalledWith('/var/dayz/workshop');
      expect(pathService.getVolumeCapacity).toHaveBeenCalledWith('/var/dayz/steamapps');
    });

    it('leaves a capacity out when the volume cannot be read', async () => {
      const dto = await build().get();

      expect(dto.storageStats).toEqual({});
    });

    it('reads a timestamp stored in milliseconds as the same instant, not a year above 9999', async () => {
      const service = await setRow({ branch: 'public' });
      const ms = Date.UTC(2026, 10, 1, 10, 0, 0);
      dbInstance.sqlite
        .prepare("UPDATE steam_settings SET created_at = ?, updated_at = ? WHERE id = 'default'")
        .run(ms, ms);

      const dto = await service.get();

      expect(dto.createdAt).toBe('2026-11-01T10:00:00.000Z');
      expect(dto.updatedAt).toBe('2026-11-01T10:00:00.000Z');
    });

    it('writes the response with the stored dates as the same ISO strings', async () => {
      const service = await setRow({
        steamCmdPath: '/opt/steamcmd/steamcmd.sh',
        steamWorkshopPath: '/opt/workshop',
        steamMetaPath: '/opt/steamapps',
        authMode: 'anonymous',
        steamUsername: null,
        branch: 'public',
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
        updatedAt: new Date('2026-11-02T11:30:00.000Z'),
      });

      const dto = await service.get();

      expect(JSON.stringify(dto)).toBe(
        JSON.stringify({
          id: 'default',
          steamCmdPath: '/opt/steamcmd/steamcmd.sh',
          steamWorkshopPath: '/opt/workshop',
          steamMetaPath: '/opt/steamapps',
          authMode: 'anonymous',
          steamUsername: null,
          hasPassword: false,
          gameServerAppId: dto.gameServerAppId,
          workshopAppId: dto.workshopAppId,
          branch: 'public',
          hasBranchPassword: false,
          hasSteamWebApiKey: false,
          sessionStatus: dto.sessionStatus,
          storageStats: {},
          createdAt: '2026-11-01T10:00:00.000Z',
          updatedAt: '2026-11-02T11:30:00.000Z',
        }),
      );
    });

    it('never exposes a secret and only reports that one is stored', async () => {
      const service = await setRow({
        steamPasswordEncrypted: 'iv:tag:a',
        branchPasswordEncrypted: 'iv:tag:b',
        steamWebApiKeyEncrypted: 'iv:tag:c',
      });

      const dto = await service.get();

      expect(dto).toMatchObject({
        hasPassword: true,
        hasBranchPassword: true,
        hasSteamWebApiKey: true,
      });
      expect(JSON.stringify(dto)).not.toContain('iv:tag');
    });
  });

  describe('update paths', () => {
    it('applies a partial update, keeps the other fields and returns storage stats', async () => {
      pathService.getVolumeCapacity.mockResolvedValue({ totalBytes: 9, freeBytes: 3 });
      const service = build();
      const before = await service.get();

      const dto = await service.update({ branch: 'experimental', gameServerAppId: 1042420 });

      expect(dto).toMatchObject({
        branch: 'experimental',
        gameServerAppId: 1042420,
        steamCmdPath: before.steamCmdPath,
        workshopAppId: before.workshopAppId,
      });
      expect(dto.storageStats?.workshop).toEqual({ totalBytes: 9, freeBytes: 3 });
      expect(readRow().branch).toBe('experimental');
    });

    it('validates only the paths that are sent', async () => {
      await build().update({ steamMetaPath: '/mnt/meta' });

      expect(pathService.validateSteamCmdPath).not.toHaveBeenCalled();
      expect(pathService.validateStoragePath).toHaveBeenCalledTimes(1);
      expect(pathService.validateStoragePath).toHaveBeenCalledWith('/mnt/meta');
    });

    it('reports the first invalid path with a fieldErrors entry and writes nothing', async () => {
      pathService.validateSteamCmdPath.mockResolvedValue({
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: 'Binary does not exist',
      });
      const service = build();
      const before = await service.get();
      const rowBefore = readRow();

      const err = await rejection(
        service.update({ steamCmdPath: '/bad/steamcmd', steamWorkshopPath: '/bad/workshop' }),
      );

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('INVALID_STEAMCMD_PATH');
      expect(err.message).toBe('Binary does not exist');
      expect(err.fieldErrors).toEqual({
        steamCmdPath: { code: 'INVALID_STEAMCMD_PATH', message: 'Binary does not exist' },
      });
      expect(pathService.validateStoragePath).not.toHaveBeenCalled();
      expect(readRow().updatedAt.getTime()).toBe(rowBefore.updatedAt.getTime());
      expect((await service.get()).steamCmdPath).toBe(before.steamCmdPath);
    });

    it('checks the workshop path before the metadata path', async () => {
      pathService.validateStoragePath.mockImplementation(async (p: string) => ({
        valid: false,
        errorCode: 'STORAGE_PATH_NOT_WRITABLE',
        message: `bad ${p}`,
      }));

      const err = await rejection(build().update({ steamWorkshopPath: '/w', steamMetaPath: '/m' }));

      expect(err.message).toBe('bad /w');
      expect(Object.keys(err.fieldErrors ?? {})).toEqual(['steamWorkshopPath']);
    });

    it.each([
      ['steamCmdPath', 'INVALID_STEAMCMD_PATH', 'Invalid SteamCMD binary path'],
      ['steamWorkshopPath', 'STORAGE_PATH_NOT_WRITABLE', 'Invalid Workshop path'],
      ['steamMetaPath', 'STORAGE_PATH_NOT_WRITABLE', 'Invalid SteamCMD metadata path'],
    ] as const)('falls back to a default code and message for %s', async (field, code, message) => {
      pathService.validateSteamCmdPath.mockResolvedValue({ valid: false });
      pathService.validateStoragePath.mockResolvedValue({ valid: false });

      const err = await rejection(build().update({ [field]: '/some/dir' }));

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe(code);
      expect(err.message).toBe(message);
      expect(err.fieldErrors).toEqual({ [field]: { code, message } });
    });
  });

  describe('update unset paths (AC-5, AC-7, AC-12)', () => {
    it('saves another setting while the paths are unset and keeps them unset', async () => {
      const service = await setRow({
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
      });

      const dto = await service.update({ branch: 'experimental', workshopAppId: 221101 });

      expect(dto).toMatchObject({
        branch: 'experimental',
        workshopAppId: 221101,
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
      });
      expect(pathService.validateSteamCmdPath).not.toHaveBeenCalled();
      expect(pathService.validateStoragePath).not.toHaveBeenCalled();
    });

    it.each([
      ['steamCmdPath', 'steamCmdPath'],
      ['steamWorkshopPath', 'steamWorkshopPath'],
      ['steamMetaPath', 'steamMetaPath'],
    ] as const)('clears %s when null is sent, without validating it', async (field, column) => {
      const service = await setRow({
        steamCmdPath: STEAMCMD,
        steamWorkshopPath: '/srv/workshop',
        steamMetaPath: '/srv/steamapps',
      });
      const before = readRow();

      const dto = await service.update({ [field]: null });

      expect(dto[field]).toBeNull();
      expect(readRow()[column]).toBeNull();
      for (const other of ['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const) {
        if (other !== field) expect(readRow()[other]).toBe(before[other]);
      }
      expect(pathService.validateSteamCmdPath).not.toHaveBeenCalled();
      expect(pathService.validateStoragePath).not.toHaveBeenCalled();
    });

    it('keeps the stored paths when they are left out', async () => {
      const service = await setRow({ steamWorkshopPath: '/srv/workshop', steamMetaPath: null });

      await service.update({ branch: 'beta' });

      expect(readRow()).toMatchObject({
        steamCmdPath: STEAMCMD,
        steamWorkshopPath: '/srv/workshop',
        steamMetaPath: null,
      });
    });

    it('sets an unset path after it passes validation', async () => {
      const service = await setRow({ steamCmdPath: null });

      const dto = await service.update({ steamCmdPath: '/new/steamcmd.sh' });

      expect(pathService.validateSteamCmdPath).toHaveBeenCalledWith('/new/steamcmd.sh');
      expect(dto.steamCmdPath).toBe('/new/steamcmd.sh');
    });

    it('stores all three paths sent as strings, as before (AC-12)', async () => {
      const service = await setRow({
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
      });

      await service.update({
        steamCmdPath: '/a/steamcmd.sh',
        steamWorkshopPath: '/a/workshop',
        steamMetaPath: '/a/meta',
      });

      expect(pathService.validateSteamCmdPath).toHaveBeenCalledWith('/a/steamcmd.sh');
      expect(pathService.validateStoragePath).toHaveBeenCalledWith('/a/workshop');
      expect(pathService.validateStoragePath).toHaveBeenCalledWith('/a/meta');
      expect(readRow()).toMatchObject({
        steamCmdPath: '/a/steamcmd.sh',
        steamWorkshopPath: '/a/workshop',
        steamMetaPath: '/a/meta',
      });
    });
  });

  describe('SteamCMD actions while the SteamCMD path is unset (AC-8)', () => {
    const accountRow = {
      authMode: 'account',
      steamUsername: 'admin_user',
      steamPasswordEncrypted: 'iv:tag:pw',
      sessionStatus: 'AUTHENTICATED',
    } as const;

    it.each([
      ['null', null],
      ['empty', ''],
      ['blank', '   '],
      ['relative', 'steamcmd'],
    ] as const)(
      'refuses clearSession with 409 INVALID_STEAMCMD_PATH for a %s path',
      async (_n, value) => {
        const service = await setRow({ ...accountRow, steamCmdPath: value });

        const err = await rejection(service.clearSession());

        expect([err.statusCode, err.errorCode]).toEqual([409, 'INVALID_STEAMCMD_PATH']);
        expect(err.fieldErrors).toBeUndefined();
        expect(runner.clearSessionTokens).not.toHaveBeenCalled();
        expect(readRow().sessionStatus).toBe('AUTHENTICATED');
        expect(hub.broadcast).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['null', null],
      ['empty', ''],
      ['relative', 'steamcmd'],
    ] as const)(
      'refuses startLogin with 409 INVALID_STEAMCMD_PATH for a %s path',
      async (_n, value) => {
        const service = await setRow({ ...accountRow, steamCmdPath: value });

        const err = await rejection(service.startLogin());

        expect([err.statusCode, err.errorCode]).toEqual([409, 'INVALID_STEAMCMD_PATH']);
        expect(runner.spawnAuthenticatedLogin).not.toHaveBeenCalled();
      },
    );

    it('refuses startLogin for an unset path before the account checks', async () => {
      const service = await setRow({ authMode: 'anonymous', steamCmdPath: null });

      const err = await rejection(service.startLogin());

      expect(err.errorCode).toBe('INVALID_STEAMCMD_PATH');
    });

    it.each([
      ['null', null],
      ['empty', ''],
      ['relative', 'steamcmd'],
    ] as const)(
      'refuses runDiagnostics with 409 INVALID_STEAMCMD_PATH for a %s path',
      async (_n, value) => {
        const service = await setRow({ steamCmdPath: value });

        const err = await rejection(service.runDiagnostics());

        expect([err.statusCode, err.errorCode]).toEqual([409, 'INVALID_STEAMCMD_PATH']);
        expect(runner.runDiagnostics).not.toHaveBeenCalled();
        expect(resolveVaultKey).not.toHaveBeenCalled();
      },
    );

    it('never names a guessed path in the refusal', async () => {
      const service = await setRow({ steamCmdPath: null });

      const err = await rejection(service.clearSession());

      expect(err.message).toBe('The SteamCMD path is not configured.');
    });
  });

  describe('update username rule', () => {
    it.each([
      ['an empty username', ''],
      ['a whitespace-only username', '   '],
      ['a null username', null],
    ])('refuses account mode with %s', async (_name, steamUsername) => {
      const err = await rejection(build().update({ authMode: 'account', steamUsername }));

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('STEAM_USERNAME_REQUIRED');
      expect(err.message).toBe(
        'Steam account username is required when account authentication mode is selected.',
      );
    });

    it('refuses account mode when no username is stored and none is sent', async () => {
      const err = await rejection(build().update({ authMode: 'account' }));

      expect(err.errorCode).toBe('STEAM_USERNAME_REQUIRED');
    });

    it('accepts account mode with the stored username', async () => {
      const service = await setRow({ steamUsername: 'stored_user' });

      const dto = await service.update({ authMode: 'account' });

      expect(dto).toMatchObject({ authMode: 'account', steamUsername: 'stored_user' });
    });

    it('accepts account mode with a username sent in the same request', async () => {
      const dto = await build().update({ authMode: 'account', steamUsername: 'operator' });

      expect(dto).toMatchObject({ authMode: 'account', steamUsername: 'operator' });
    });

    it('refuses clearing the username while the stored mode is account', async () => {
      const service = await setRow({ authMode: 'account', steamUsername: 'stored_user' });

      const err = await rejection(service.update({ steamUsername: null }));

      expect(err.errorCode).toBe('STEAM_USERNAME_REQUIRED');
      expect(readRow().steamUsername).toBe('stored_user');
    });

    it('accepts anonymous mode without a username', async () => {
      const dto = await build().update({ authMode: 'anonymous' });

      expect(dto.authMode).toBe('anonymous');
    });

    it('checks the paths before the username rule', async () => {
      pathService.validateSteamCmdPath.mockResolvedValue({
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: 'bad',
      });

      const err = await rejection(
        build().update({ authMode: 'account', steamUsername: '', steamCmdPath: '/bad' }),
      );

      expect(err.errorCode).toBe('INVALID_STEAMCMD_PATH');
    });
  });

  describe('update encryption', () => {
    it('encrypts every secret with the vault key and stores only the ciphertext', async () => {
      const dto = await build().update({
        steamPassword: 'pw',
        branchPassword: 'bp',
        steamWebApiKey: 'key',
      });

      const row = readRow();
      expect(row.steamPasswordEncrypted).toBe('iv:tag:pw');
      expect(row.branchPasswordEncrypted).toBe('iv:tag:bp');
      expect(row.steamWebApiKeyEncrypted).toBe('iv:tag:key');
      expect(encryptVaultSecret).toHaveBeenCalledWith('pw', VAULT_KEY);
      expect(dto).toMatchObject({
        hasPassword: true,
        hasBranchPassword: true,
        hasSteamWebApiKey: true,
      });
      expect(JSON.stringify(dto)).not.toContain('iv:tag');
    });

    it('does not touch the vault when no secret is sent', async () => {
      await build().update({ branch: 'custom' });

      expect(resolveVaultKey).not.toHaveBeenCalled();
      expect(encryptVaultSecret).not.toHaveBeenCalled();
    });

    it('keeps every stored secret when none is sent', async () => {
      const service = await setRow({
        steamPasswordEncrypted: 'iv:tag:a',
        branchPasswordEncrypted: 'iv:tag:b',
        steamWebApiKeyEncrypted: 'iv:tag:c',
      });

      await service.update({ branch: 'custom' });

      expect(readRow()).toMatchObject({
        steamPasswordEncrypted: 'iv:tag:a',
        branchPasswordEncrypted: 'iv:tag:b',
        steamWebApiKeyEncrypted: 'iv:tag:c',
      });
    });

    it('keeps the stored password when an empty steamPassword is sent', async () => {
      const service = await setRow({ steamPasswordEncrypted: 'iv:tag:a' });

      await service.update({ steamPassword: '' });

      expect(readRow().steamPasswordEncrypted).toBe('iv:tag:a');
    });

    it.each([
      ['branchPassword', 'branchPasswordEncrypted'],
      ['steamWebApiKey', 'steamWebApiKeyEncrypted'],
    ] as const)('clears %s when null, empty or blank is sent', async (field, column) => {
      const service = await setRow({ [column]: 'iv:tag:old' });

      for (const value of [null, '', '   ']) {
        dbInstance.db
          .update(steamSettings)
          .set({ [column]: 'iv:tag:old' })
          .where(eq(steamSettings.id, 'default'))
          .run();
        await service.update({ [field]: value });
        expect(readRow()[column]).toBeNull();
      }
    });

    it('stores the branch password and the API key trimmed', async () => {
      await build().update({ branchPassword: '  bp  ', steamWebApiKey: ' key ' });

      expect(readRow()).toMatchObject({
        branchPasswordEncrypted: 'iv:tag:bp',
        steamWebApiKeyEncrypted: 'iv:tag:key',
      });
    });

    it('fails with 500 VAULT_KEY_UNAVAILABLE when the vault key does not verify', async () => {
      vi.mocked(verifyVaultKey).mockReturnValue(false);
      const service = build();
      await service.get();
      const rowBefore = readRow();

      const err = await rejection(service.update({ steamPassword: 'pw', branch: 'custom' }));

      expect(err.statusCode).toBe(500);
      expect(err.errorCode).toBe('VAULT_KEY_UNAVAILABLE');
      expect(err.message).toBe(
        'Encryption vault key is unavailable or failed verification vector.',
      );
      expect(readRow()).toEqual(rowBefore);
    });

    it.each([
      ['steamPassword', 'Failed to encrypt Steam credentials: boom'],
      ['branchPassword', 'Failed to encrypt branch password: boom'],
      ['steamWebApiKey', 'Failed to encrypt Steam Web API key: boom'],
    ] as const)(
      'fails with 500 VAULT_ENCRYPTION_FAILED and writes nothing when %s cannot be encrypted',
      async (field, message) => {
        vi.mocked(encryptVaultSecret).mockImplementation(() => {
          throw new Error('boom');
        });
        const service = build();
        await service.get();
        const rowBefore = readRow();

        const err = await rejection(service.update({ [field]: 'secret', branch: 'custom' }));

        expect(err.statusCode).toBe(500);
        expect(err.errorCode).toBe('VAULT_ENCRYPTION_FAILED');
        expect(err.message).toBe(message);
        expect(readRow()).toEqual(rowBefore);
      },
    );
  });

  describe('clearSession', () => {
    it.each([
      [1, 'Session tokens cleared successfully (1 file removed).'],
      [3, 'Session tokens cleared successfully (3 files removed).'],
      [0, 'Session tokens cleared successfully (0 files removed).'],
    ])('answers with the removed count %i', async (clearedCount, message) => {
      runner.clearSessionTokens.mockResolvedValue({ success: true, clearedCount });

      expect(await (await setRow({})).clearSession()).toEqual({ success: true, message });
    });

    it('clears the tokens of the stored SteamCMD, resets the status and broadcasts it', async () => {
      const service = await setRow({
        steamCmdPath: '/opt/steamcmd',
        sessionStatus: 'AUTHENTICATED',
      });

      await service.clearSession();

      expect(runner.clearSessionTokens).toHaveBeenCalledWith('/opt/steamcmd');
      expect(readRow().sessionStatus).toBe('UNAUTHENTICATED');
      expect(hub.broadcast).toHaveBeenCalledTimes(1);
      expect(hub.broadcast).toHaveBeenCalledWith('steam.auth.status', {
        status: 'UNAUTHENTICATED',
      });
    });

    it('fails with 409 SESSION_CLEAR_FAILED and keeps the status when clearing throws', async () => {
      const service = await setRow({ sessionStatus: 'AUTHENTICATED' });
      runner.clearSessionTokens.mockImplementation(() => {
        throw new Error('EBUSY: locked');
      });

      const err = await rejection(service.clearSession());

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SESSION_CLEAR_FAILED');
      expect(err.message).toBe('EBUSY: locked');
      expect(readRow().sessionStatus).toBe('AUTHENTICATED');
      expect(hub.broadcast).not.toHaveBeenCalled();
    });

    it('fails with 409 SESSION_CLEAR_FAILED and keeps the status when clearing rejects', async () => {
      const service = await setRow({ sessionStatus: 'AUTHENTICATED' });
      runner.clearSessionTokens.mockRejectedValue(
        Object.assign(new Error('Failed to clear session tokens: EBUSY'), {
          errorCode: 'SESSION_CLEAR_FAILED',
        }),
      );

      const err = await rejection(service.clearSession());

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SESSION_CLEAR_FAILED');
      expect(err.message).toBe('Failed to clear session tokens: EBUSY');
      expect(readRow().sessionStatus).toBe('AUTHENTICATED');
      expect(hub.broadcast).not.toHaveBeenCalled();
    });
  });

  describe('startLogin', () => {
    const accountRow = {
      authMode: 'account',
      steamUsername: 'admin_user',
      steamPasswordEncrypted: 'iv:tag:pw',
    } as const;

    it.each([
      ['anonymous mode', { authMode: 'anonymous', steamUsername: 'admin_user' }],
      ['no stored username', { authMode: 'account', steamUsername: null }],
    ] as const)('refuses with 400 STEAM_USERNAME_REQUIRED for %s', async (_name, values) => {
      const service = await setRow({ ...values, steamPasswordEncrypted: 'iv:tag:pw' });

      const err = await rejection(service.startLogin());

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('STEAM_USERNAME_REQUIRED');
      expect(err.message).toBe(
        'Dedicated Steam account mode and username are required to initiate authentication.',
      );
      expect(runner.spawnAuthenticatedLogin).not.toHaveBeenCalled();
    });

    it('refuses with 400 VALIDATION_FAILED when no password is stored', async () => {
      const service = await setRow({ ...accountRow, steamPasswordEncrypted: null });

      const err = await rejection(service.startLogin());

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('VALIDATION_FAILED');
      expect(err.message).toBe(
        'No Steam account password stored in vault. Save credentials before authenticating.',
      );
    });

    it('starts the login with the stored row and the vault key', async () => {
      const service = await setRow(accountRow);

      const result = await service.startLogin();

      expect(result).toEqual({ success: true, message: 'Authentication process initiated.' });
      expect(runner.spawnAuthenticatedLogin).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'default', steamUsername: 'admin_user' }),
        VAULT_KEY,
        expect.any(Function),
      );
    });

    it('stores every session status the runner reports', async () => {
      const service = await setRow({ ...accountRow, sessionStatus: 'UNAUTHENTICATED' });
      runner.spawnAuthenticatedLogin.mockImplementation(
        async (_row: unknown, _key: unknown, onStatus: (status: string) => void) => {
          onStatus('AUTHENTICATED');
        },
      );

      await service.startLogin();

      expect(readRow().sessionStatus).toBe('AUTHENTICATED');
    });

    it.each([
      [
        coded('Task in progress', 'TASK_CONCURRENCY_CONFLICT'),
        409,
        'TASK_CONCURRENCY_CONFLICT',
        'Task in progress',
      ],
      [coded('', 'TASK_CONCURRENCY_CONFLICT'), 409, 'TASK_CONCURRENCY_CONFLICT', ''],
      [
        codedWithoutMessage('TASK_CONCURRENCY_CONFLICT'),
        409,
        'TASK_CONCURRENCY_CONFLICT',
        'Another Steam task is already in progress.',
      ],
      [coded('spawn exploded'), 500, 'INTERNAL_SERVER_ERROR', 'spawn exploded'],
      [
        new ServiceError(409, 'STEAMCMD_START_FAILED', 'SteamCMD could not be started.'),
        409,
        'STEAMCMD_START_FAILED',
        'SteamCMD could not be started.',
      ],
    ] as const)('maps the runner failure %#', async (failure, status, code, message) => {
      const service = await setRow(accountRow);
      runner.spawnAuthenticatedLogin.mockRejectedValue(failure);

      const err = await rejection(service.startLogin());

      expect([err.statusCode, err.errorCode, err.message]).toEqual([status, code, message]);
    });
  });

  describe('respondToChallenge', () => {
    it('submits the code to the runner and confirms', async () => {
      const result = await build().respondToChallenge(CHALLENGE_ID, '8K9B2');

      expect(runner.submitChallengeOtp).toHaveBeenCalledWith(CHALLENGE_ID, '8K9B2');
      expect(result).toEqual({ success: true, message: 'Challenge response submitted.' });
    });

    it.each([
      [
        coded('Not found', 'CHALLENGE_NOT_FOUND_OR_EXPIRED'),
        404,
        'CHALLENGE_NOT_FOUND_OR_EXPIRED',
        'Not found',
      ],
      [coded('Exited', 'CHALLENGE_PROCESS_INVALID'), 409, 'CHALLENGE_PROCESS_INVALID', 'Exited'],
      [coded('plain'), 409, 'CHALLENGE_PROCESS_INVALID', 'plain'],
      [coded('', 'CHALLENGE_PROCESS_INVALID'), 409, 'CHALLENGE_PROCESS_INVALID', ''],
      [
        codedWithoutMessage('CHALLENGE_PROCESS_INVALID'),
        409,
        'CHALLENGE_PROCESS_INVALID',
        'Failed to submit challenge OTP',
      ],
    ] as const)('maps the runner failure %#', async (failure, status, code, message) => {
      runner.submitChallengeOtp.mockImplementation(() => {
        throw failure;
      });

      const err = await rejection(build().respondToChallenge(CHALLENGE_ID, '8K9B2'));

      expect([err.statusCode, err.errorCode, err.message]).toEqual([status, code, message]);
    });
  });

  describe('abortChallenge', () => {
    it('aborts the challenge in the runner and confirms', async () => {
      const result = await build().abortChallenge(CHALLENGE_ID);

      expect(runner.abortChallenge).toHaveBeenCalledWith(CHALLENGE_ID);
      expect(result).toEqual({ success: true, message: 'Challenge aborted.' });
    });

    it.each([
      [coded('Gone', 'CHALLENGE_PROCESS_INVALID'), 'CHALLENGE_PROCESS_INVALID', 'Gone'],
      [coded('plain'), 'CHALLENGE_NOT_FOUND_OR_EXPIRED', 'plain'],
      [coded('', 'CHALLENGE_NOT_FOUND_OR_EXPIRED'), 'CHALLENGE_NOT_FOUND_OR_EXPIRED', ''],
      [
        codedWithoutMessage('CHALLENGE_NOT_FOUND_OR_EXPIRED'),
        'CHALLENGE_NOT_FOUND_OR_EXPIRED',
        'Failed to abort challenge',
      ],
    ] as const)('maps the runner failure %# to 404', async (failure, code, message) => {
      runner.abortChallenge.mockImplementation(() => {
        throw failure;
      });

      const err = await rejection(build().abortChallenge(CHALLENGE_ID));

      expect([err.statusCode, err.errorCode, err.message]).toEqual([404, code, message]);
    });
  });

  describe('runDiagnostics', () => {
    it('runs the diagnostics against the stored row and the vault key and returns the result', async () => {
      const service = await setRow({ steamCmdPath: '/opt/steamcmd' });

      const result = await service.runDiagnostics();

      expect(result).toEqual(diagnosticsResult(true));
      expect(runner.runDiagnostics).toHaveBeenCalledWith(
        expect.objectContaining({ steamCmdPath: '/opt/steamcmd' }),
        VAULT_KEY,
        expect.any(Function),
      );
    });

    it('marks the session authenticated and broadcasts it after a probe success in account mode', async () => {
      const service = await setRow({ authMode: 'account', sessionStatus: 'UNAUTHENTICATED' });

      await service.runDiagnostics();

      expect(readRow().sessionStatus).toBe('AUTHENTICATED');
      expect(hub.broadcast).toHaveBeenCalledWith('steam.auth.status', { status: 'AUTHENTICATED' });
    });

    it.each([
      ['a failed probe in account mode', 'account', false],
      ['a probe that was not checked in account mode', 'account', null],
      ['a successful probe in anonymous mode', 'anonymous', true],
    ] as const)('leaves the status and sends no event after %s', async (_name, authMode, ok) => {
      const service = await setRow({ authMode, sessionStatus: 'UNAUTHENTICATED' });
      runner.runDiagnostics.mockResolvedValue(diagnosticsResult(ok));

      await service.runDiagnostics();

      expect(readRow().sessionStatus).toBe('UNAUTHENTICATED');
      expect(hub.broadcast).not.toHaveBeenCalled();
    });

    it('stores every session status the runner reports', async () => {
      const service = await setRow({ sessionStatus: 'UNAUTHENTICATED' });
      runner.runDiagnostics.mockImplementation(
        async (_row: unknown, _key: unknown, onStatus: (status: string) => void) => {
          onStatus('CHALLENGE_REQUIRED');
          return diagnosticsResult(false);
        },
      );

      await service.runDiagnostics();

      expect(readRow().sessionStatus).toBe('CHALLENGE_REQUIRED');
    });

    it.each([
      [coded('Busy', 'TASK_CONCURRENCY_CONFLICT'), 409, 'TASK_CONCURRENCY_CONFLICT', 'Busy'],
      [coded('', 'TASK_CONCURRENCY_CONFLICT'), 409, 'TASK_CONCURRENCY_CONFLICT', ''],
      [
        codedWithoutMessage('TASK_CONCURRENCY_CONFLICT'),
        409,
        'TASK_CONCURRENCY_CONFLICT',
        'Task conflict',
      ],
      [coded('probe exploded'), 500, 'INTERNAL_SERVER_ERROR', 'probe exploded'],
    ] as const)('maps the runner failure %#', async (failure, status, code, message) => {
      runner.runDiagnostics.mockRejectedValue(failure);

      const err = await rejection((await setRow({})).runDiagnostics());

      expect([err.statusCode, err.errorCode, err.message]).toEqual([status, code, message]);
    });
  });

  describe('installSteamCmd', () => {
    const MANAGED_DIR = '/managed/steamcmd';
    const INSTALLED = '/managed/steamcmd/steamcmd.sh';
    const HEALTH = { marker: 'refreshed' };

    let runnerBusy: boolean;
    let registryBusy: boolean;
    let installFn: ReturnType<typeof vi.fn>;
    let refresh: ReturnType<typeof vi.fn>;
    let calls: string[];
    let beginInstall: ReturnType<typeof vi.fn>;
    let endInstall: ReturnType<typeof vi.fn>;

    const buildInstaller = (withRegistry = true) =>
      new SteamSettingsService({
        db: dbInstance.db,
        hub,
        pathService: pathService as unknown as SteamPathService,
        runner: {
          isBusy: () => runnerBusy,
          beginInstall,
          endInstall,
        } as unknown as SteamRunnerService,
        health: { refresh } as never,
        taskRegistry: withRegistry ? { isSteamCmdBusy: () => registryBusy } : undefined,
        steamCmdDir: MANAGED_DIR,
        installFn,
      });

    const expectInUse = (err: ServiceError) => {
      expect([err.statusCode, err.errorCode]).toEqual([409, 'TASK_CONCURRENCY_CONFLICT']);
      expect(err.message).toMatch(/in use/i);
      expect(err.message).toMatch(/wait/i);
      expect(err.message).toMatch(/try again|retry/i);
    };

    beforeEach(() => {
      runnerBusy = false;
      registryBusy = false;
      calls = [];
      beginInstall = vi.fn(() => void calls.push('begin'));
      endInstall = vi.fn(() => void calls.push('end'));
      installFn = vi.fn(async () => {
        calls.push('install');
        return INSTALLED;
      });
      refresh = vi.fn().mockResolvedValue(HEALTH);
    });

    it('installs into the managed dir, stores the path, refreshes health and returns the result', async () => {
      const service = buildInstaller();

      const result = await service.installSteamCmd();

      expect(installFn).toHaveBeenCalledWith({
        targetDir: MANAGED_DIR,
        isBusy: expect.any(Function),
      });
      expect(readRow().steamCmdPath).toBe(INSTALLED);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ success: true, installedPath: INSTALLED, health: HEALTH });
    });

    it('refuses while the task registry holds the SteamCMD lock and never calls the installer', async () => {
      registryBusy = true;

      const err = await rejection(buildInstaller().installSteamCmd());

      expectInUse(err);
      expect(installFn).not.toHaveBeenCalled();
    });

    it('refuses while the runner is busy and never calls the installer', async () => {
      runnerBusy = true;

      const err = await rejection(buildInstaller().installSteamCmd());

      expectInUse(err);
      expect(installFn).not.toHaveBeenCalled();
    });

    it('refuses on a busy runner when no task registry is wired', async () => {
      runnerBusy = true;

      const err = await rejection(buildInstaller(false).installSteamCmd());

      expectInUse(err);
      expect(installFn).not.toHaveBeenCalled();
    });

    it('installs without a task registry on an idle system', async () => {
      const result = await buildInstaller(false).installSteamCmd();

      expect(result.installedPath).toBe(INSTALLED);
    });

    it('refuses a second install while the first is in flight, then allows one after it finishes', async () => {
      const finishers: ((path: string) => void)[] = [];
      installFn.mockImplementationOnce(
        () => new Promise<string>(resolve => finishers.push(resolve)),
      );
      const service = buildInstaller(false);

      const first = service.installSteamCmd();
      const err = await rejection(service.installSteamCmd());
      finishers[0](INSTALLED);
      await first;
      const third = await service.installSteamCmd();

      expectInUse(err);
      expect(installFn).toHaveBeenCalledTimes(2);
      expect(third.success).toBe(true);
    });

    it('holds the runner install flag around the installer', async () => {
      await buildInstaller().installSteamCmd();

      expect(calls).toEqual(['begin', 'install', 'end']);
    });

    it('releases the runner install flag when the installer throws', async () => {
      installFn.mockImplementationOnce(async () => {
        calls.push('install');
        throw new Error('download failed');
      });

      await expect(buildInstaller().installSteamCmd()).rejects.toThrow('download failed');

      expect(calls).toEqual(['begin', 'install', 'end']);
    });

    it('does not take the runner install flag when the install is refused', async () => {
      runnerBusy = true;

      await rejection(buildInstaller().installSteamCmd());

      expect(beginInstall).not.toHaveBeenCalled();
      expect(endInstall).not.toHaveBeenCalled();
    });

    it('passes an isBusy callback that follows the task registry', async () => {
      await buildInstaller().installSteamCmd();
      const { isBusy } = installFn.mock.calls[0][0] as { isBusy: () => boolean };

      expect(isBusy()).toBe(false);
      registryBusy = true;
      expect(isBusy()).toBe(true);
    });

    it('clears the in-flight flag when the installer throws so a new install works', async () => {
      installFn.mockRejectedValueOnce(new Error('download failed'));
      const service = buildInstaller();

      await expect(service.installSteamCmd()).rejects.toThrow('download failed');
      const result = await service.installSteamCmd();

      expect(result.installedPath).toBe(INSTALLED);
    });
  });

  describe('health and detection', () => {
    const CANDIDATES = [{ path: '/opt/steamcmd/steamcmd.sh', source: 'default', executable: true }];

    it('returns the health the health service reports', async () => {
      const health = { status: 'ready' };
      const getHealth = vi.fn().mockResolvedValue(health);
      const service = new SteamSettingsService({
        db: dbInstance.db,
        hub,
        health: { getHealth } as never,
      });

      await expect(service.getHealth()).resolves.toBe(health);
      expect(getHealth).toHaveBeenCalledTimes(1);
    });

    it('detects candidates around the managed SteamCMD directory', async () => {
      const detectFn = vi.fn().mockResolvedValue(CANDIDATES);
      const service = new SteamSettingsService({
        db: dbInstance.db,
        hub,
        steamCmdDir: '/managed/steamcmd',
        detectFn,
      });

      await expect(service.detectSteamCmd()).resolves.toEqual({ candidates: CANDIDATES });
      expect(detectFn).toHaveBeenCalledWith({ managedDir: '/managed/steamcmd' });
    });

    it('detects with an empty managed directory when none is configured', async () => {
      const detectFn = vi.fn().mockResolvedValue([]);
      const service = new SteamSettingsService({ db: dbInstance.db, hub, detectFn });

      await expect(service.detectSteamCmd()).resolves.toEqual({ candidates: [] });
      expect(detectFn).toHaveBeenCalledWith({ managedDir: '' });
    });

    it('refuses to install without a managed SteamCMD directory and never calls the installer', async () => {
      const installFn = vi.fn();
      const service = new SteamSettingsService({ db: dbInstance.db, hub, installFn });

      const err = await rejection(service.installSteamCmd());

      expect([err.statusCode, err.errorCode]).toEqual([500, 'STEAMCMD_INSTALL_FAILED']);
      expect(err.message).toBe('Managed SteamCMD directory is not configured.');
      expect(installFn).not.toHaveBeenCalled();
    });
  });
});
