import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { steamSettingsSchema } from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  decryptVaultSecret,
  encryptVaultSecret,
  initDatabase,
  resolveVaultKey,
  steamSettings,
} from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { ServiceError } from '../services/service-error';
import { steamPathService } from '../services/steam/steam-path.service';
import { steamRunnerService } from '../services/steam/steam-runner.service';
import { SteamSettingsService } from '../services/steam/steam-settings.service';
import { spawnInConsole } from '../services/steam/steamcmd-console';
import { startSteamCmd } from '../services/steam/steamcmd-signin';

// The process start is the boundary: Windows starts SteamCMD in a console, Linux with spawn.
vi.mock('../services/steam/steamcmd-console', () => ({ spawnInConsole: vi.fn() }));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});

// Absolute on every host and never present: the runner is mocked wherever it would run.
const STEAMCMD = path.join(os.tmpdir(), 'dsm-route-steamcmd', 'steamcmd.exe');

describe('Steam Routes (/api/v1/settings/steam)', () => {
  let app: FastifyInstance;
  let dbInstance: DatabaseInstance;
  let adminToken: string;
  let setupToken: string;

  beforeAll(async () => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const config = loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      LOG_LEVEL: 'silent',
    });

    app = buildApp({
      config,
      db: dbInstance,
    });

    await app.ready();

    adminToken = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
    setupToken = signSession(app, { sub: 'setup-id', role: 'setup' }).accessToken;

    // Normalize timestamp for test database baseline
    const now = new Date();
    dbInstance.db
      .update(steamSettings)
      .set({ createdAt: now, updatedAt: now })
      .where(eq(steamSettings.id, 'default'))
      .run();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // Clear session, login and diagnostics refuse while the SteamCMD path is unset (AC-8).
  const configureSteamCmd = () =>
    dbInstance.db
      .update(steamSettings)
      .set({ steamCmdPath: STEAMCMD })
      .where(eq(steamSettings.id, 'default'))
      .run();

  const setRow = (values: Partial<typeof steamSettings.$inferInsert>) =>
    dbInstance.db.update(steamSettings).set(values).where(eq(steamSettings.id, 'default')).run();

  const readRow = () =>
    dbInstance.db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get()!;

  const send = (method: 'GET' | 'PATCH' | 'POST', url: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1/settings/steam${url}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload,
    });

  afterAll(async () => {
    await app.close();
    dbInstance.close();
  });

  describe('RBAC & Authentication Boundaries', () => {
    it('returns 401 Unauthorized when no auth token is provided', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
      });
      expect(res.statusCode).toBe(401);
    });

    it('returns 403 Forbidden when accessed by non-admin role (setup)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${setupToken}` },
      });
      expect(res.statusCode).toBe(403);
      const body = res.json();
      expect(body.errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    });

    it.each([
      ['no role', undefined],
      ['an unknown role', 'viewer'],
    ])('returns 403 Forbidden for a token with %s', async (_name, role) => {
      const token = signSession(app, { tokenRole: role ?? null }).accessToken;
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    });

    it('returns 403 Forbidden when non-admin attempts PATCH', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${setupToken}` },
        payload: { branch: 'experimental' },
      });
      expect(res.statusCode).toBe(403);
    });

    it('returns 403 Forbidden when non-admin attempts POST /session/login (REQ-08)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/login',
        headers: { authorization: `Bearer ${setupToken}` },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().errorCode).toBe('AUTH_FORBIDDEN_ADMIN_REQUIRED');
    });
  });

  describe('GET /api/v1/settings/steam (REQ-01, ARCH-01)', () => {
    it('returns current settings without exposing plaintext passwords', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      const parsed = steamSettingsSchema.parse(body);

      expect(parsed.id).toBe('default');
      expect(parsed.authMode).toBe('anonymous');
      expect(parsed.gameServerAppId).toBe(223350);
      expect(parsed.workshopAppId).toBe(221100);
      expect(parsed.branch).toBe('public');
      expect(parsed.hasPassword).toBe(false);
      expect(parsed.hasSteamWebApiKey).toBe(false);
      expect(body).not.toHaveProperty('steamPassword');
      expect(body).not.toHaveProperty('steamPasswordEncrypted');
      expect(body).not.toHaveProperty('branchPasswordEncrypted');
      expect(body).not.toHaveProperty('steamWebApiKey');
      expect(body).not.toHaveProperty('steamWebApiKeyEncrypted');
      expect(body).toHaveProperty('storageStats');
    });

    it('returns all three paths unset on a new database (AC-1)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
        authMode: 'anonymous',
        gameServerAppId: 223350,
        workshopAppId: 221100,
        branch: 'public',
      });
      expect(res.json().storageStats).toEqual({});
    });

    it('creates a missing default row on read with no guessed paths (AC-2)', async () => {
      dbInstance.db.delete(steamSettings).where(eq(steamSettings.id, 'default')).run();

      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        id: 'default',
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
        authMode: 'anonymous',
        steamUsername: null,
        hasPassword: false,
        hasBranchPassword: false,
        hasSteamWebApiKey: false,
        sessionStatus: 'UNAUTHENTICATED',
      });
      expect(dbInstance.db.select().from(steamSettings).all()).toHaveLength(1);
    });

    it('includes storageStats with workshop and meta partition metrics (REQ-13)', async () => {
      dbInstance.db
        .update(steamSettings)
        .set({ steamWorkshopPath: '/srv/dayz/workshop', steamMetaPath: '/srv/dayz/steamapps' })
        .where(eq(steamSettings.id, 'default'))
        .run();
      vi.spyOn(steamPathService, 'getVolumeCapacity').mockImplementation(
        async (targetPath: string | null) =>
          targetPath?.includes('workshop')
            ? { totalBytes: 500_000_000_000, freeBytes: 150_000_000_000 }
            : { totalBytes: 250_000_000_000, freeBytes: 80_000_000_000 },
      );

      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.storageStats).toBeDefined();
      expect(body.storageStats.workshop).toEqual({
        totalBytes: 500_000_000_000,
        freeBytes: 150_000_000_000,
      });
      expect(body.storageStats.meta).toEqual({
        totalBytes: 250_000_000_000,
        freeBytes: 80_000_000_000,
      });
    });
  });

  describe('PATCH /api/v1/settings/steam (REQ-01, REQ-02, REQ-03, GUARD-01, GUARD-03)', () => {
    it('updates valid settings, encrypts password in database, and returns masked state', async () => {
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({ valid: true });
      vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({ valid: true });

      const payload = {
        authMode: 'account' as const,
        steamUsername: 'dayz_operator_42',
        steamPassword: 'VaultPassword2026!',
        gameServerAppId: 1042420,
        workshopAppId: 221100,
        branch: 'experimental',
        branchPassword: 'BranchSecretPass!',
      };

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.authMode).toBe('account');
      expect(body.steamUsername).toBe('dayz_operator_42');
      expect(body.gameServerAppId).toBe(1042420);
      expect(body.branch).toBe('experimental');
      expect(body.hasPassword).toBe(true);
      expect(body.hasBranchPassword).toBe(true);
      expect(body.storageStats).toBeDefined();

      // Verify AES-256-GCM encryption in database at rest (ARCH-01)
      const row = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get();

      expect(row).toBeDefined();
      expect(row!.steamPasswordEncrypted).toContain(':');
      expect(row!.steamPasswordEncrypted).not.toBe('VaultPassword2026!');
      expect(row!.branchPasswordEncrypted).toContain(':');

      const vaultKey = resolveVaultKey();
      const decryptedSteam = decryptVaultSecret(row!.steamPasswordEncrypted!, vaultKey);
      expect(decryptedSteam).toBe('VaultPassword2026!');

      const decryptedBranch = decryptVaultSecret(row!.branchPasswordEncrypted!, vaultKey);
      expect(decryptedBranch).toBe('BranchSecretPass!');
    });

    it('preserves existing password when omitted in update (REQ-03)', async () => {
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({ valid: true });
      vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({ valid: true });

      const rowBefore = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          branch: 'custom-branch',
        },
      });

      expect(res.statusCode).toBe(200);
      const rowAfter = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;

      expect(rowAfter.branch).toBe('custom-branch');
      expect(rowAfter.steamPasswordEncrypted).toBe(rowBefore.steamPasswordEncrypted);
    });

    it('refuses update when account mode is selected without a username (REQ-03)', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          authMode: 'account',
          steamUsername: '',
        },
      });

      expect(res.statusCode).toBe(400);
      const body = res.json();
      expect(body.errorCode).toBe('STEAM_USERNAME_REQUIRED');
    });

    it('refuses update with INVALID_STEAMCMD_PATH and mutates zero rows (GUARD-01)', async () => {
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: 'Binary does not exist',
      });

      const rowBefore = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          steamCmdPath:
            process.platform === 'win32'
              ? 'C:\\nonexistent\\steamcmd.exe'
              : '/nonexistent/steamcmd',
        },
      });

      expect(res.statusCode).toBe(400);
      const body = res.json();
      expect(body.errorCode).toBe('INVALID_STEAMCMD_PATH');
      // The offending field is named so the client can highlight it (user feedback contract)
      expect(body.fieldErrors).toEqual({
        steamCmdPath: { code: 'INVALID_STEAMCMD_PATH', message: 'Binary does not exist' },
      });

      // Guarantee zero mutations
      const rowAfter = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;

      expect(rowAfter.updatedAt.getTime()).toBe(rowBefore.updatedAt.getTime());
    });

    it('refuses update with STORAGE_PATH_NOT_WRITABLE for unwritable workshop path (GUARD-01)', async () => {
      vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({
        valid: false,
        errorCode: 'STORAGE_PATH_NOT_WRITABLE',
        message: 'No write access',
      });

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          steamWorkshopPath:
            process.platform === 'win32' ? 'D:\\read_only\\workshop' : '/mnt/ro/workshop',
        },
      });

      expect(res.statusCode).toBe(400);
      const body = res.json();
      expect(body.errorCode).toBe('STORAGE_PATH_NOT_WRITABLE');
      expect(body.fieldErrors).toEqual({
        steamWorkshopPath: { code: 'STORAGE_PATH_NOT_WRITABLE', message: 'No write access' },
      });
    });

    it('names steamMetaPath in fieldErrors when only the metadata path is invalid', async () => {
      vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({
        valid: false,
        errorCode: 'STORAGE_PATH_INVALID',
        message: 'Path traversal is not permitted',
      });

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          steamMetaPath: process.platform === 'win32' ? 'D:\\meta' : '/mnt/meta',
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({
        errorCode: 'STORAGE_PATH_INVALID',
        fieldErrors: {
          steamMetaPath: {
            code: 'STORAGE_PATH_INVALID',
            message: 'Path traversal is not permitted',
          },
        },
      });
    });

    it.each(['pass\nword', 'pass\rword', 'pass\r\nword'])(
      'refuses a steamPassword with a line break (%j) with fieldErrors.steamPassword and keeps the stored password (AC-4)',
      async steamPassword => {
        vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({ valid: true });
        vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({ valid: true });
        const rowBefore = dbInstance.db
          .select()
          .from(steamSettings)
          .where(eq(steamSettings.id, 'default'))
          .get()!;

        const res = await app.inject({
          method: 'PATCH',
          url: '/api/v1/settings/steam',
          headers: { authorization: `Bearer ${adminToken}` },
          payload: { steamPassword },
        });

        expect(res.statusCode).toBe(400);
        const body = res.json();
        expect(body.errorCode).toBe('VALIDATION_FAILED');
        expect(body.fieldErrors).toHaveProperty('steamPassword');

        const rowAfter = dbInstance.db
          .select()
          .from(steamSettings)
          .where(eq(steamSettings.id, 'default'))
          .get()!;
        expect(rowAfter.steamPasswordEncrypted).toBe(rowBefore.steamPasswordEncrypted);
      },
    );

    it.each([
      ['steamUsername', '+quit'],
      ['steamUsername', 'na\u0000me'],
      ['steamUsername', 'name\n'],
      ['steamPassword', 'p'.repeat(129)],
      ['steamPassword', 'pass\u0000word'],
      ['branchPassword', 'b'.repeat(129)],
      ['branchPassword', 'branch\nsecret'],
    ])(
      'refuses %s %j with 400 VALIDATION_FAILED and a field error, changing nothing (AC-1, AC-2)',
      async (field, value) => {
        vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({ valid: true });
        vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({ valid: true });
        const rowBefore = dbInstance.db
          .select()
          .from(steamSettings)
          .where(eq(steamSettings.id, 'default'))
          .get();

        const res = await app.inject({
          method: 'PATCH',
          url: '/api/v1/settings/steam',
          headers: { authorization: `Bearer ${adminToken}` },
          payload: { [field]: value },
        });

        expect(res.statusCode).toBe(400);
        const body = res.json();
        expect(body.errorCode).toBe('VALIDATION_FAILED');
        expect(Object.keys(body.fieldErrors)).toEqual([field]);
        expect(
          dbInstance.db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get(),
        ).toEqual(rowBefore);
      },
    );

    it('accepts an ordinary username and a 128-character password (AC-1, AC-2)', async () => {
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({ valid: true });
      vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({ valid: true });

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { steamUsername: 'dayz_operator', steamPassword: 'p'.repeat(128) },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().steamUsername).toBe('dayz_operator');
      expect(res.json().hasPassword).toBe(true);
    });

    it('encrypts steamWebApiKey at rest, preserves when omitted, and clears when null or empty string', async () => {
      const saveRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          steamWebApiKey: 'STEAM_WEB_API_KEY_SECRET_1234',
        },
      });
      expect(saveRes.statusCode).toBe(200);
      const savedBody = saveRes.json();
      expect(savedBody.hasSteamWebApiKey).toBe(true);
      expect(savedBody).not.toHaveProperty('steamWebApiKey');
      expect(savedBody).not.toHaveProperty('steamWebApiKeyEncrypted');

      const rowAfterSave = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;
      expect(rowAfterSave.steamWebApiKeyEncrypted).toBeTruthy();
      expect(rowAfterSave.steamWebApiKeyEncrypted).not.toBe('STEAM_WEB_API_KEY_SECRET_1234');
      expect(decryptVaultSecret(rowAfterSave.steamWebApiKeyEncrypted!, resolveVaultKey())).toBe(
        'STEAM_WEB_API_KEY_SECRET_1234',
      );

      // Omitting steamWebApiKey preserves encrypted value
      const omitRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { branch: 'public' },
      });
      expect(omitRes.statusCode).toBe(200);
      expect(omitRes.json().hasSteamWebApiKey).toBe(true);

      // Sending null clears stored key
      const clearNullRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { steamWebApiKey: null },
      });
      expect(clearNullRes.statusCode).toBe(200);
      expect(clearNullRes.json().hasSteamWebApiKey).toBe(false);
      const rowAfterClear = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;
      expect(rowAfterClear.steamWebApiKeyEncrypted).toBeNull();

      // Re-save then clear via empty string
      await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { steamWebApiKey: 'TEMP_KEY' },
      });
      const clearEmptyRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/settings/steam',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { steamWebApiKey: '   ' },
      });
      expect(clearEmptyRes.statusCode).toBe(200);
      expect(clearEmptyRes.json().hasSteamWebApiKey).toBe(false);
    });
  });

  describe('POST /api/v1/settings/steam/session/clear (REQ-04)', () => {
    beforeEach(configureSteamCmd);

    it('clears session tokens and updates sessionStatus to UNAUTHENTICATED', async () => {
      const clearSpy = vi.spyOn(steamRunnerService, 'clearSessionTokens').mockReturnValue({
        success: true,
        clearedCount: 3,
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/clear',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(body.message).toContain('3');
      expect(body).not.toHaveProperty('clearedCount');
      const settingsRow = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(clearSpy).toHaveBeenCalledWith(settingsRow.steamCmdPath);

      const row = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get()!;
      expect(row.sessionStatus).toBe('UNAUTHENTICATED');
    });

    it.each([
      [0, '0 files removed'],
      [1, '1 file removed'],
      [4, '4 files removed'],
    ])('words the removed count %i as "%s" (CR-7)', async (clearedCount, expected) => {
      vi.spyOn(steamRunnerService, 'clearSessionTokens').mockReturnValue({
        success: true,
        clearedCount,
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/clear',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().message).toContain(expected);
      if (clearedCount === 1) expect(res.json().message).not.toContain('1 files');
    });

    it('returns 409 SESSION_CLEAR_FAILED if filesystem locks prevent clearing', async () => {
      vi.spyOn(steamRunnerService, 'clearSessionTokens').mockImplementation(() => {
        const error = new Error('EBUSY: resource locked');
        (error as unknown as { errorCode: string }).errorCode = 'SESSION_CLEAR_FAILED';
        throw error;
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/clear',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(409);
      const body = res.json();
      expect(body.errorCode).toBe('SESSION_CLEAR_FAILED');
    });
  });

  describe('POST /api/v1/settings/steam/session/login', () => {
    beforeEach(configureSteamCmd);

    it('returns 409 STEAMCMD_START_FAILED without the OS text when SteamCMD cannot be started', async () => {
      const binaryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-route-broken-steamcmd-'));
      const binaryPath = path.join(
        binaryDir,
        process.platform === 'win32' ? 'steamcmd.exe' : 'steamcmd.sh',
      );
      fs.writeFileSync(binaryPath, 'not a program', { mode: 0o755 });
      setRow({
        steamCmdPath: binaryPath,
        authMode: 'account',
        steamUsername: 'admin_user',
        steamPasswordEncrypted: encryptVaultSecret('invented-password', resolveVaultKey()),
      });
      const cannotStart = () => {
        throw new Error('Cannot create process, error code: 216');
      };
      vi.mocked(process.platform === 'win32' ? spawnInConsole : spawn).mockImplementationOnce(
        cannotStart,
      );

      try {
        const res = await send('POST', '/session/login');

        expect({ status: res.statusCode, ...res.json() }).toMatchObject({
          status: 409,
          errorCode: 'STEAMCMD_START_FAILED',
        });
        expect(res.body).not.toContain('Cannot create process');
        expect(res.body).not.toContain('216');
        expect(steamRunnerService.isBusy()).toBe(false);
      } finally {
        fs.rmSync(binaryDir, { recursive: true, force: true });
      }
    });

    it('writes the start error message to the server log, not to the response', async () => {
      const warn = vi.spyOn(app.log, 'warn');
      vi.spyOn(steamRunnerService, 'spawnAuthenticatedLogin').mockImplementation(async () => {
        vi.mocked(spawnInConsole).mockImplementationOnce(() => {
          throw new Error('error code: 216');
        });
        vi.mocked(spawn).mockImplementationOnce(() => {
          throw new Error('error code: 216');
        });
        startSteamCmd(STEAMCMD, []);
      });
      setRow({
        authMode: 'account',
        steamUsername: 'admin_user',
        steamPasswordEncrypted: 'mock-encrypted-password',
      });

      const res = await send('POST', '/session/login');

      expect(res.statusCode).toBe(409);
      expect(res.body).not.toContain('216');
      expect(warn).toHaveBeenCalledWith(
        { reason: 'error code: 216' },
        'SteamCMD could not be started',
      );
      vi.mocked(spawnInConsole).mockReset();
    });

    it('answers 500 without the thrown value when something that is not an Error is thrown', async () => {
      vi.spyOn(SteamSettingsService.prototype, 'startLogin').mockRejectedValue('raw-thrown-value');

      const res = await send('POST', '/session/login');

      expect(res.statusCode).toBe(500);
      expect(res.body).not.toContain('raw-thrown-value');
    });

    it('returns 400 STEAM_USERNAME_REQUIRED if authMode is not account', async () => {
      dbInstance.db
        .update(steamSettings)
        .set({ authMode: 'anonymous' })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/login',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('STEAM_USERNAME_REQUIRED');
    });

    it('returns 400 VALIDATION_FAILED if password is not saved', async () => {
      dbInstance.db
        .update(steamSettings)
        .set({ authMode: 'account', steamUsername: 'admin_user', steamPasswordEncrypted: null })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/login',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('VALIDATION_FAILED');
    });

    it('successfully spawns authenticated login workflow', async () => {
      dbInstance.db
        .update(steamSettings)
        .set({
          authMode: 'account',
          steamUsername: 'admin_user',
          steamPasswordEncrypted: 'mock-encrypted-password',
        })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const spawnSpy = vi
        .spyOn(steamRunnerService, 'spawnAuthenticatedLogin')
        .mockResolvedValue(undefined);

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/login',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().success).toBe(true);
      expect(spawnSpy).toHaveBeenCalled();
    });

    it('returns 409 TASK_CONCURRENCY_CONFLICT if runner is busy (REQ-08)', async () => {
      dbInstance.db
        .update(steamSettings)
        .set({
          authMode: 'account',
          steamUsername: 'admin_user',
          steamPasswordEncrypted: 'mock-encrypted-password',
        })
        .where(eq(steamSettings.id, 'default'))
        .run();

      vi.spyOn(steamRunnerService, 'spawnAuthenticatedLogin').mockImplementation(() => {
        const err = new Error('Task in progress');
        (err as unknown as { errorCode: string }).errorCode = 'TASK_CONCURRENCY_CONFLICT';
        throw err;
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/session/login',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(409);
      expect(res.json().errorCode).toBe('TASK_CONCURRENCY_CONFLICT');
    });
  });

  describe('POST /api/v1/settings/steam/challenge/respond (REQ-06, GUARD-02)', () => {
    it('rejects invalid OTP code format with 400 VALIDATION_FAILED', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/challenge/respond',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: 'lowercase',
        },
      });

      expect(res.statusCode).toBe(400);
      const body = res.json();
      expect(body.errorCode).toBe('VALIDATION_FAILED');
    });

    it('returns 404 CHALLENGE_NOT_FOUND_OR_EXPIRED if challenge is unknown', async () => {
      vi.spyOn(steamRunnerService, 'submitChallengeOtp').mockImplementation(() => {
        const err = new Error('Not found');
        (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_NOT_FOUND_OR_EXPIRED';
        throw err;
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/challenge/respond',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8K9B2',
        },
      });

      expect(res.statusCode).toBe(404);
      const body = res.json();
      expect(body.errorCode).toBe('CHALLENGE_NOT_FOUND_OR_EXPIRED');
    });

    it('returns 409 CHALLENGE_PROCESS_INVALID if child process has exited (GUARD-02)', async () => {
      vi.spyOn(steamRunnerService, 'submitChallengeOtp').mockImplementation(() => {
        const err = new Error('Process exited');
        (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_PROCESS_INVALID';
        throw err;
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/challenge/respond',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8K9B2',
        },
      });

      expect(res.statusCode).toBe(409);
      const body = res.json();
      expect(body.errorCode).toBe('CHALLENGE_PROCESS_INVALID');
    });

    it('successfully submits valid 2FA response', async () => {
      const submitSpy = vi
        .spyOn(steamRunnerService, 'submitChallengeOtp')
        .mockReturnValue(undefined);

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/challenge/respond',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8K9B2',
        },
      });

      expect(res.statusCode).toBe(200);
      expect(submitSpy).toHaveBeenCalledWith('c8273645-1234-4567-89ab-cdef01234567', '8K9B2');
    });
  });

  describe('POST /api/v1/settings/steam/challenge/abort (REQ-06)', () => {
    it('successfully aborts active challenge', async () => {
      const abortSpy = vi.spyOn(steamRunnerService, 'abortChallenge').mockReturnValue(undefined);

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/challenge/abort',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
        },
      });

      expect(res.statusCode).toBe(200);
      expect(abortSpy).toHaveBeenCalledWith('c8273645-1234-4567-89ab-cdef01234567');
    });
  });

  describe('POST /api/v1/settings/steam/diagnostics (REQ-07)', () => {
    beforeEach(configureSteamCmd);

    it('executes diagnostics runner and returns probe metrics', async () => {
      vi.spyOn(steamRunnerService, 'runDiagnostics').mockResolvedValue({
        success: true,
        steamCmdValid: true,
        steamCmdVersion: '1730000000',
        workshopPathWritable: true,
        workshopFreeBytes: 150000000000,
        metaPathWritable: true,
        metaFreeBytes: 80000000000,
        connectionSuccess: true,
        latencyMs: 95,
        logs: ['Probe started', 'Probe finished'],
        timestamp: new Date().toISOString(),
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/diagnostics',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(body.latencyMs).toBe(95);
      expect(body.logs).toHaveLength(2);
    });

    it('returns 409 TASK_CONCURRENCY_CONFLICT if runner is busy', async () => {
      vi.spyOn(steamRunnerService, 'runDiagnostics').mockImplementation(() => {
        const error = new Error('Task in progress');
        (error as unknown as { errorCode: string }).errorCode = 'TASK_CONCURRENCY_CONFLICT';
        throw error;
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/diagnostics',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(409);
      const body = res.json();
      expect(body.errorCode).toBe('TASK_CONCURRENCY_CONFLICT');
    });

    it('transitions database sessionStatus to AUTHENTICATED and broadcasts SSE event on probe success in account mode (REQ-11)', async () => {
      dbInstance.db
        .update(steamSettings)
        .set({
          authMode: 'account',
          sessionStatus: 'UNAUTHENTICATED',
        })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const broadcastSpy = vi.spyOn(app.sseHub, 'broadcast');

      vi.spyOn(steamRunnerService, 'runDiagnostics').mockResolvedValue({
        success: true,
        steamCmdValid: true,
        steamCmdVersion: '1730000000',
        workshopPathWritable: true,
        workshopFreeBytes: 150000000000,
        metaPathWritable: true,
        metaFreeBytes: 80000000000,
        connectionSuccess: true,
        latencyMs: 82,
        logs: ['Probe started', 'Connecting anonymously to Steam Public...', 'Success'],
        timestamp: new Date().toISOString(),
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/diagnostics',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);

      const updated = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get();

      expect(updated?.sessionStatus).toBe('AUTHENTICATED');
      expect(broadcastSpy).toHaveBeenCalledWith('steam.auth.status', { status: 'AUTHENTICATED' });
    });

    it('does not transition sessionStatus when connection fails or when in anonymous mode (REQ-11)', async () => {
      // Case A: connectionSuccess is false in account mode
      dbInstance.db
        .update(steamSettings)
        .set({
          authMode: 'account',
          sessionStatus: 'UNAUTHENTICATED',
        })
        .where(eq(steamSettings.id, 'default'))
        .run();

      const broadcastSpy = vi.spyOn(app.sseHub, 'broadcast');

      vi.spyOn(steamRunnerService, 'runDiagnostics').mockResolvedValue({
        success: false,
        steamCmdValid: true,
        steamCmdVersion: '1730000000',
        workshopPathWritable: true,
        workshopFreeBytes: 150000000000,
        metaPathWritable: true,
        metaFreeBytes: 80000000000,
        connectionSuccess: false,
        latencyMs: null,
        logs: ['Connection timed out'],
        timestamp: new Date().toISOString(),
      });

      const resFail = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/diagnostics',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(resFail.statusCode).toBe(200);
      let settingsRow = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get();
      expect(settingsRow?.sessionStatus).toBe('UNAUTHENTICATED');
      expect(broadcastSpy).not.toHaveBeenCalledWith('steam.auth.status', {
        status: 'AUTHENTICATED',
      });

      // Case B: connectionSuccess is true but in anonymous mode
      dbInstance.db
        .update(steamSettings)
        .set({
          authMode: 'anonymous',
          sessionStatus: 'UNAUTHENTICATED',
        })
        .where(eq(steamSettings.id, 'default'))
        .run();

      vi.spyOn(steamRunnerService, 'runDiagnostics').mockResolvedValue({
        success: true,
        steamCmdValid: true,
        steamCmdVersion: '1730000000',
        workshopPathWritable: true,
        workshopFreeBytes: 150000000000,
        metaPathWritable: true,
        metaFreeBytes: 80000000000,
        connectionSuccess: true,
        latencyMs: 75,
        logs: ['OK'],
        timestamp: new Date().toISOString(),
      });

      const resAnon = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/steam/diagnostics',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(resAnon.statusCode).toBe(200);
      settingsRow = dbInstance.db
        .select()
        .from(steamSettings)
        .where(eq(steamSettings.id, 'default'))
        .get();
      expect(settingsRow?.sessionStatus).toBe('UNAUTHENTICATED');
      expect(broadcastSpy).not.toHaveBeenCalledWith('steam.auth.status', {
        status: 'AUTHENTICATED',
      });
    });
  });

  describe('behavior pinned before the service extraction (R-SVC-4 goldens)', () => {
    beforeEach(configureSteamCmd);

    const challengeId = 'c8273645-1234-4567-89ab-cdef01234567';
    const win = process.platform === 'win32';
    const storedCipher = 'iv:tag:stored';

    it('reports the first invalid path (SteamCMD before workshop) and skips the later checks', async () => {
      const cmdSpy = vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: 'cmd bad',
      });
      const storageSpy = vi.spyOn(steamPathService, 'validateStoragePath');
      const before = readRow();

      const res = await send('PATCH', '', {
        steamCmdPath: win ? 'C:\\bad\\steamcmd.exe' : '/bad/steamcmd',
        steamWorkshopPath: win ? 'D:\\bad\\workshop' : '/bad/workshop',
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('INVALID_STEAMCMD_PATH');
      expect(Object.keys(res.json().fieldErrors)).toEqual(['steamCmdPath']);
      expect(cmdSpy).toHaveBeenCalledTimes(1);
      expect(storageSpy).not.toHaveBeenCalled();
      expect(readRow().updatedAt.getTime()).toBe(before.updatedAt.getTime());
    });

    it.each([
      ['steamCmdPath', 'INVALID_STEAMCMD_PATH', 'Invalid SteamCMD binary path'],
      ['steamWorkshopPath', 'STORAGE_PATH_NOT_WRITABLE', 'Invalid Workshop path'],
      ['steamMetaPath', 'STORAGE_PATH_NOT_WRITABLE', 'Invalid SteamCMD metadata path'],
    ])(
      'falls back to a default code and message when the %s check gives none',
      async (field, code, message) => {
        vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({ valid: false });
        vi.spyOn(steamPathService, 'validateStoragePath').mockReturnValue({ valid: false });

        const res = await send('PATCH', '', { [field]: win ? 'D:\\some\\dir' : '/some/dir' });

        expect(res.statusCode).toBe(400);
        expect(res.json().errorCode).toBe(code);
        expect(res.json().message).toBe(message);
        expect(res.json().fieldErrors).toEqual({ [field]: { code, message } });
      },
    );

    it('checks the paths before the account username rule', async () => {
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockReturnValue({
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: 'cmd bad',
      });

      const res = await send('PATCH', '', {
        authMode: 'account',
        steamUsername: '',
        steamCmdPath: win ? 'C:\\bad\\steamcmd.exe' : '/bad/steamcmd',
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('INVALID_STEAMCMD_PATH');
    });

    it('refuses a whitespace-only username in account mode', async () => {
      const res = await send('PATCH', '', { authMode: 'account', steamUsername: '   ' });

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('STEAM_USERNAME_REQUIRED');
    });

    it('accepts account mode when a username is already stored and none is sent', async () => {
      setRow({ authMode: 'anonymous', steamUsername: 'stored_user' });

      const res = await send('PATCH', '', { authMode: 'account' });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ authMode: 'account', steamUsername: 'stored_user' });
    });

    it('keeps the stored password when an empty steamPassword is sent', async () => {
      setRow({ steamPasswordEncrypted: storedCipher });

      const res = await send('PATCH', '', { steamPassword: '' });

      expect(res.statusCode).toBe(200);
      expect(readRow().steamPasswordEncrypted).toBe(storedCipher);
    });

    it('clears the branch password when null is sent', async () => {
      setRow({ branchPasswordEncrypted: storedCipher });

      const res = await send('PATCH', '', { branchPassword: null });

      expect(res.statusCode).toBe(200);
      expect(res.json().hasBranchPassword).toBe(false);
      expect(readRow().branchPasswordEncrypted).toBeNull();
    });

    it('stores a branch password with surrounding whitespace trimmed', async () => {
      const res = await send('PATCH', '', { branchPassword: '  trimmed  ' });

      expect(res.statusCode).toBe(200);
      expect(decryptVaultSecret(readRow().branchPasswordEncrypted!, resolveVaultKey())).toBe(
        'trimmed',
      );
    });

    it.each(['pass word', '+pw', '-pw'])(
      'refuses the branch password %j on the branchPassword field',
      async branchPassword => {
        const res = await send('PATCH', '', { branchPassword });

        expect(res.statusCode).toBe(400);
        expect(res.json().fieldErrors?.branchPassword).toBeDefined();
      },
    );

    it('answers 400 STEAM_USERNAME_REQUIRED for a login in account mode without a username', async () => {
      setRow({ authMode: 'account', steamUsername: null });

      const res = await send('POST', '/session/login');

      expect(res.statusCode).toBe(400);
      expect(res.json().errorCode).toBe('STEAM_USERNAME_REQUIRED');
    });

    it('answers a login with the started message and stores the status the runner reports', async () => {
      setRow({
        authMode: 'account',
        steamUsername: 'admin_user',
        steamPasswordEncrypted: 'iv:tag:pw',
        sessionStatus: 'UNAUTHENTICATED',
      });
      vi.spyOn(steamRunnerService, 'spawnAuthenticatedLogin').mockImplementation(
        async (_settings, _key, onStatus) => onStatus('AUTHENTICATED'),
      );

      const res = await send('POST', '/session/login');

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ success: true, message: 'Authentication process initiated.' });
      expect(readRow().sessionStatus).toBe('AUTHENTICATED');
    });

    it('broadcasts UNAUTHENTICATED after clearing the session', async () => {
      vi.spyOn(steamRunnerService, 'clearSessionTokens').mockReturnValue({
        success: true,
        clearedCount: 1,
      });
      const broadcastSpy = vi.spyOn(app.sseHub, 'broadcast');

      const res = await send('POST', '/session/clear');

      expect(res.statusCode).toBe(200);
      expect(broadcastSpy).toHaveBeenCalledWith('steam.auth.status', {
        status: 'UNAUTHENTICATED',
      });
    });

    it('keeps the session status and sends no event when clearing fails', async () => {
      setRow({ sessionStatus: 'AUTHENTICATED' });
      vi.spyOn(steamRunnerService, 'clearSessionTokens').mockImplementation(() => {
        throw new Error('EBUSY: locked');
      });
      const broadcastSpy = vi.spyOn(app.sseHub, 'broadcast');

      const res = await send('POST', '/session/clear');

      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ errorCode: 'SESSION_CLEAR_FAILED' });
      expect(res.json().message).toBe('EBUSY: locked');
      expect(readRow().sessionStatus).toBe('AUTHENTICATED');
      expect(broadcastSpy).not.toHaveBeenCalled();
    });

    it.each([
      {
        action: 'respond',
        method: 'submitChallengeOtp',
        payload: { challengeId, code: '8K9B2' },
        status: 409,
        code: 'CHALLENGE_PROCESS_INVALID',
      },
      {
        action: 'abort',
        method: 'abortChallenge',
        payload: { challengeId },
        status: 404,
        code: 'CHALLENGE_NOT_FOUND_OR_EXPIRED',
      },
    ] as const)(
      'maps a $action failure without an error code to its default code',
      async ({ action, method, payload, status, code }) => {
        vi.spyOn(steamRunnerService, method).mockImplementation(() => {
          throw new Error('plain failure');
        });

        const res = await send('POST', `/challenge/${action}`, payload);

        expect(res.statusCode).toBe(status);
        expect(res.json().errorCode).toBe(code);
        expect(res.json().message).toBe('plain failure');
      },
    );

    it.each([
      ['/session/login', 'spawnAuthenticatedLogin'],
      ['/diagnostics', 'runDiagnostics'],
    ] as const)(
      'maps an unexpected runner failure on %s to 500 INTERNAL_SERVER_ERROR with its message',
      async (url, method) => {
        setRow({
          authMode: 'account',
          steamUsername: 'admin_user',
          steamPasswordEncrypted: 'iv:tag:pw',
        });
        vi.spyOn(steamRunnerService, method).mockImplementation(() => {
          throw new Error('spawn exploded');
        });

        const res = await send('POST', url);

        expect(res.statusCode).toBe(500);
        expect(res.json().errorCode).toBe('INTERNAL_SERVER_ERROR');
        expect(res.json().message).toBe('spawn exploded');
      },
    );
  });

  describe('unset Steam paths (AC-7, AC-8, AC-10, AC-12)', () => {
    beforeEach(() => {
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockResolvedValue({ valid: true });
      vi.spyOn(steamPathService, 'validateStoragePath').mockResolvedValue({ valid: true });
      setRow({
        steamCmdPath: STEAMCMD,
        steamWorkshopPath: '/srv/dayz/workshop',
        steamMetaPath: '/srv/dayz/steamapps',
        authMode: 'account',
        steamUsername: 'admin_user',
        steamPasswordEncrypted: 'iv:tag:pw',
        sessionStatus: 'AUTHENTICATED',
      });
    });

    it.each([
      ['/session/clear', 'clearSessionTokens'],
      ['/session/login', 'spawnAuthenticatedLogin'],
      ['/diagnostics', 'runDiagnostics'],
    ] as const)(
      'refuses POST %s with 409 INVALID_STEAMCMD_PATH while SteamCMD is unset (AC-8)',
      async (url, runnerMethod) => {
        setRow({ steamCmdPath: null });
        const runnerSpy = vi.spyOn(steamRunnerService, runnerMethod);

        const res = await send('POST', url);

        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({
          errorCode: 'INVALID_STEAMCMD_PATH',
          message: 'The SteamCMD path is not configured.',
        });
        expect(res.json().fieldErrors).toBeUndefined();
        expect(runnerSpy).not.toHaveBeenCalled();
        expect(readRow().sessionStatus).toBe('AUTHENTICATED');
      },
    );

    it.each(['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const)(
      'clears %s when PATCH sends null and GET then returns null (AC-7)',
      async field => {
        const res = await send('PATCH', '', { [field]: null });

        expect(res.statusCode).toBe(200);
        expect(res.json()[field]).toBeNull();
        expect(readRow()[field]).toBeNull();
        expect((await send('GET', '')).json()[field]).toBeNull();
      },
    );

    it.each(['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const)(
      'refuses an empty string for %s with 400 and a field error, keeping the path (AC-7)',
      async field => {
        const before = readRow()[field];

        const res = await send('PATCH', '', { [field]: '' });

        expect(res.statusCode).toBe(400);
        expect(res.json().errorCode).toBe('VALIDATION_FAILED');
        expect(Object.keys(res.json().fieldErrors)).toEqual([field]);
        expect(readRow()[field]).toBe(before);
      },
    );

    it('saves another setting while all paths are unset and keeps them unset (AC-5)', async () => {
      setRow({ steamCmdPath: null, steamWorkshopPath: null, steamMetaPath: null });

      const res = await send('PATCH', '', { branch: 'experimental', workshopAppId: 221101 });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        branch: 'experimental',
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
      });
    });

    it('accepts the old payload with three non-empty paths (AC-12)', async () => {
      setRow({ steamCmdPath: null, steamWorkshopPath: null, steamMetaPath: null });
      const payload = {
        steamCmdPath: path.join(os.tmpdir(), 'other', 'steamcmd.exe'),
        steamWorkshopPath: path.join(os.tmpdir(), 'other', 'workshop'),
        steamMetaPath: path.join(os.tmpdir(), 'other', 'steamapps'),
      };

      const res = await send('PATCH', '', payload);

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject(payload);
      expect(readRow()).toMatchObject(payload);
    });

    it('answers diagnostics with 200 and reports an unset working folder as not configured (AC-10)', async () => {
      setRow({ steamMetaPath: null, authMode: 'anonymous' });
      // An invalid binary stops the probe before any process starts; the folder checks still run.
      vi.spyOn(steamPathService, 'validateSteamCmdPath').mockResolvedValue({ valid: false });
      const diskSpace = vi.spyOn(steamPathService, 'getAvailableDiskSpace');

      const res = await send('POST', '/diagnostics');

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ metaPathWritable: false, metaFreeBytes: null });
      expect(
        (res.json().logs as string[]).some(l => l.endsWith('Meta path check: NOT CONFIGURED')),
      ).toBe(true);
      expect(diskSpace).not.toHaveBeenCalledWith(null);
      expect(diskSpace).not.toHaveBeenCalledWith('');
    });
  });

  describe('health, detect and install (DSM-00342, DSM-00343, DSM-00344)', () => {
    const health = {
      status: 'ok',
      configuredPath: STEAMCMD,
      resolvedPath: STEAMCMD,
      workshopPathConfigured: true,
      reason: null,
      checkedAt: '2026-01-01T00:00:00.000Z',
    } as const;

    it('rejects GET /health without a token with 401', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/settings/steam/health' });
      expect(res.statusCode).toBe(401);
    });

    it('answers GET /health with the service health', async () => {
      vi.spyOn(app.steamSettingsService, 'getHealth').mockResolvedValue(health);

      const res = await send('GET', '/health');

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(health);
    });

    it('answers POST /detect with the detected candidates', async () => {
      const candidates = [{ path: STEAMCMD, source: 'managed', executable: true }] as const;
      vi.spyOn(app.steamSettingsService, 'detectSteamCmd').mockResolvedValue({
        candidates: [...candidates],
      });

      const res = await send('POST', '/detect');

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ candidates });
    });

    it('answers POST /install with the install result', async () => {
      const result = { success: true, installedPath: STEAMCMD, health };
      vi.spyOn(app.steamSettingsService, 'installSteamCmd').mockResolvedValue(result);

      const res = await send('POST', '/install');

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(result);
    });

    it.each([
      ['/detect', 'detectSteamCmd'],
      ['/install', 'installSteamCmd'],
    ] as const)('maps a service failure of POST %s to its API error', async (url, method) => {
      vi.spyOn(app.steamSettingsService, method).mockRejectedValue(
        new ServiceError(500, 'STEAMCMD_INSTALL_FAILED', 'nope'),
      );

      const res = await send('POST', url);

      expect(res.statusCode).toBe(500);
      expect(res.json().errorCode).toBe('STEAMCMD_INSTALL_FAILED');
    });

    it.each(['/detect', '/install'])(
      'refuses POST %s for a non-admin session with 403',
      async url => {
        const res = await app.inject({
          method: 'POST',
          url: `/api/v1/settings/steam${url}`,
          headers: { authorization: `Bearer ${setupToken}` },
        });
        expect(res.statusCode).toBe(403);
      },
    );
  });
});
