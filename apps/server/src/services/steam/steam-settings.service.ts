import { eq } from 'drizzle-orm';

import {
  type ApiErrorCode,
  STEAM_AUTH_STATUS_EVENT,
  type SteamCmdDetectResponseDto,
  type SteamCmdHealthDto,
  type SteamCmdInstallResultDto,
  type SteamDiagnosticsResultDto,
  type SteamSettingsDto,
  steamSettingsSchema,
  type StorageStats,
  type UpdateSteamSettingsDto,
} from '@aegis/api-contracts';
import {
  type DsmDatabase,
  encryptVaultSecret,
  resolveVaultKey,
  type SteamSettings,
  steamSettings,
  verifyVaultKey,
} from '@aegis/database';

import { toSafeIso } from '../../utils/iso-date';
import { ServiceError } from '../service-error';
import type { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { detectSteamCmdCandidates, type DetectSteamCmdOptions } from './steam-detect.service';
import { SteamHealthService } from './steam-health.service';
import { installSteamCmd, type InstallSteamCmdOptions } from './steam-install.service';
import {
  type PathValidationResult,
  type SteamPathService,
  steamPathService,
} from './steam-path.service';
import {
  type SteamRunnerService,
  steamRunnerService,
  type SteamSessionStatusType,
} from './steam-runner.service';
import { requireSteamCmdPath } from './steamcmd-paths';

export interface SteamSettingsServiceDeps {
  db: DsmDatabase;
  hub: { broadcast: (event: string, data: unknown) => void };
  pathService?: SteamPathService;
  runner?: SteamRunnerService;
  health?: SteamHealthService;
  taskRegistry?: Pick<BackgroundTaskRegistry, 'isSteamCmdBusy'>;
  steamCmdDir?: string;
  detectFn?: (options: DetectSteamCmdOptions) => Promise<SteamCmdDetectResponseDto['candidates']>;
  installFn?: (options: InstallSteamCmdOptions) => Promise<string>;
}

type SteamPathField = 'steamCmdPath' | 'steamWorkshopPath' | 'steamMetaPath';

interface SteamPathCheck {
  field: SteamPathField;
  validate: (value: string, paths: SteamPathService) => Promise<PathValidationResult>;
  fallbackCode: ApiErrorCode;
  fallbackMessage: string;
}

const STEAM_PATH_CHECKS: readonly SteamPathCheck[] = [
  {
    field: 'steamCmdPath',
    validate: (value, paths) => paths.validateSteamCmdPath(value),
    fallbackCode: 'INVALID_STEAMCMD_PATH',
    fallbackMessage: 'Invalid SteamCMD binary path',
  },
  {
    field: 'steamWorkshopPath',
    validate: (value, paths) => paths.validateStoragePath(value),
    fallbackCode: 'STORAGE_PATH_NOT_WRITABLE',
    fallbackMessage: 'Invalid Workshop path',
  },
  {
    field: 'steamMetaPath',
    validate: (value, paths) => paths.validateStoragePath(value),
    fallbackCode: 'STORAGE_PATH_NOT_WRITABLE',
    fallbackMessage: 'Invalid SteamCMD metadata path',
  },
];

interface EncryptedSecrets {
  steamPassword: string | null;
  branchPassword: string | null;
  steamWebApiKey: string | null;
}

interface CodedError {
  errorCode?: ApiErrorCode;
  message?: string;
}

function mapSteamSettingsDetail(row: SteamSettings, storageStats?: StorageStats): SteamSettingsDto {
  return steamSettingsSchema.parse({
    id: row.id,
    steamCmdPath: row.steamCmdPath,
    steamWorkshopPath: row.steamWorkshopPath,
    steamMetaPath: row.steamMetaPath,
    authMode: row.authMode,
    steamUsername: row.steamUsername,
    hasPassword: Boolean(row.steamPasswordEncrypted),
    gameServerAppId: row.gameServerAppId,
    workshopAppId: row.workshopAppId,
    branch: row.branch,
    hasBranchPassword: Boolean(row.branchPasswordEncrypted),
    hasSteamWebApiKey: Boolean(row.steamWebApiKeyEncrypted),
    sessionStatus: row.sessionStatus,
    storageStats,
    createdAt: toSafeIso(row.createdAt),
    updatedAt: toSafeIso(row.updatedAt),
  });
}

function encryptField(
  plaintext: string | undefined | null,
  vaultKey: Buffer,
): { encrypted: string | null; error?: never } | { encrypted?: never; error: string } {
  if (plaintext === undefined || plaintext === '' || plaintext === null) {
    return { encrypted: null };
  }
  try {
    return { encrypted: encryptVaultSecret(plaintext, vaultKey) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

function resolveNullableEncryptedSecret(
  rawValue: string | null | undefined,
  currentEncrypted: string | null,
  vaultKey: Buffer,
  fieldLabel: string,
): { value?: string | null; error?: string } {
  if (rawValue === undefined) {
    return { value: currentEncrypted };
  }
  const normalized = rawValue === null ? null : rawValue.trim();
  const res = encryptField(normalized, vaultKey);
  if (res.error) {
    return { error: `Failed to encrypt ${fieldLabel}: ${res.error}` };
  }
  return { value: res.encrypted ?? null };
}

function encryptionFailure(errorCode: ApiErrorCode, message: string): ServiceError {
  return new ServiceError(500, errorCode, message);
}

function resolveEncryptionSecrets(
  data: UpdateSteamSettingsDto,
  current: SteamSettings,
): EncryptedSecrets {
  if (
    data.steamPassword === undefined &&
    data.branchPassword === undefined &&
    data.steamWebApiKey === undefined
  ) {
    return {
      steamPassword: current.steamPasswordEncrypted,
      branchPassword: current.branchPasswordEncrypted,
      steamWebApiKey: current.steamWebApiKeyEncrypted,
    };
  }

  const vaultKey = resolveVaultKey();
  if (!verifyVaultKey(vaultKey)) {
    throw encryptionFailure(
      'VAULT_KEY_UNAVAILABLE',
      'Encryption vault key is unavailable or failed verification vector.',
    );
  }

  let newSteamPassword = current.steamPasswordEncrypted;
  if (data.steamPassword !== undefined && data.steamPassword !== '') {
    const res = encryptField(data.steamPassword, vaultKey);
    if (res.error) {
      throw encryptionFailure(
        'VAULT_ENCRYPTION_FAILED',
        `Failed to encrypt Steam credentials: ${res.error}`,
      );
    }
    newSteamPassword = res.encrypted ?? null;
  }

  const branchResult = resolveNullableEncryptedSecret(
    data.branchPassword,
    current.branchPasswordEncrypted,
    vaultKey,
    'branch password',
  );
  if (branchResult.error) {
    throw encryptionFailure('VAULT_ENCRYPTION_FAILED', branchResult.error);
  }

  const apiKeyResult = resolveNullableEncryptedSecret(
    data.steamWebApiKey,
    current.steamWebApiKeyEncrypted,
    vaultKey,
    'Steam Web API key',
  );
  if (apiKeyResult.error) {
    throw encryptionFailure('VAULT_ENCRYPTION_FAILED', apiKeyResult.error);
  }

  return {
    steamPassword: newSteamPassword,
    branchPassword: branchResult.value ?? null,
    steamWebApiKey: apiKeyResult.value ?? null,
  };
}

/** Steam settings rules: defaults, path checks, vault encryption, session and diagnostics. */
export class SteamSettingsService {
  private readonly healthService: SteamHealthService;
  private installing = false;

  constructor(private readonly deps: SteamSettingsServiceDeps) {
    this.healthService = deps.health ?? new SteamHealthService(deps.db);
  }

  // Resolved per call so spies on the shared instances keep working.
  private get paths(): SteamPathService {
    return this.deps.pathService ?? steamPathService;
  }

  private get runner(): SteamRunnerService {
    return this.deps.runner ?? steamRunnerService;
  }

  async get(): Promise<SteamSettingsDto> {
    return await this.toDto(this.getOrCreateDefaultSettings());
  }

  async getHealth(): Promise<SteamCmdHealthDto> {
    return await this.healthService.getHealth();
  }

  async detectSteamCmd(): Promise<SteamCmdDetectResponseDto> {
    const managedDir = this.deps.steamCmdDir ?? '';
    const detect = this.deps.detectFn ?? detectSteamCmdCandidates;
    const candidates = await detect({ managedDir });
    return { candidates };
  }

  async installSteamCmd(): Promise<SteamCmdInstallResultDto> {
    const targetDir = this.deps.steamCmdDir;
    if (!targetDir) {
      throw new ServiceError(
        500,
        'STEAMCMD_INSTALL_FAILED',
        'Managed SteamCMD directory is not configured.',
      );
    }

    // Install replaces the managed directory, which running SteamCMD tasks and sessions use.
    if (this.installing || this.runner.isBusy() || this.deps.taskRegistry?.isSteamCmdBusy()) {
      throw new ServiceError(
        409,
        'TASK_CONCURRENCY_CONFLICT',
        'SteamCMD is in use by another task or install. Wait for it to finish and try again.',
      );
    }

    const install = this.deps.installFn ?? installSteamCmd;
    this.runner.beginInstall();
    this.installing = true;
    let installedPath: string;
    try {
      installedPath = await install({
        targetDir,
        isBusy: () => Boolean(this.deps.taskRegistry?.isSteamCmdBusy()),
      });
    } finally {
      this.installing = false;
      this.runner.endInstall();
    }

    this.getOrCreateDefaultSettings();
    this.deps.db
      .update(steamSettings)
      .set({
        steamCmdPath: installedPath,
        updatedAt: new Date(),
      })
      .where(eq(steamSettings.id, 'default'))
      .run();

    const health = await this.healthService.refresh();
    return { success: true, installedPath, health };
  }

  async update(data: UpdateSteamSettingsDto): Promise<SteamSettingsDto> {
    await this.validatePathPreconditions(data);

    const current = this.getOrCreateDefaultSettings();

    const effectiveMode = data.authMode ?? current.authMode;
    const effectiveUsername =
      data.steamUsername !== undefined ? data.steamUsername : current.steamUsername;

    if (effectiveMode === 'account' && (!effectiveUsername || effectiveUsername.trim() === '')) {
      throw new ServiceError(
        400,
        'STEAM_USERNAME_REQUIRED',
        'Steam account username is required when account authentication mode is selected.',
      );
    }

    const encryption = resolveEncryptionSecrets(data, current);

    this.deps.db
      .update(steamSettings)
      .set({
        steamCmdPath: data.steamCmdPath === undefined ? current.steamCmdPath : data.steamCmdPath,
        steamWorkshopPath:
          data.steamWorkshopPath === undefined ? current.steamWorkshopPath : data.steamWorkshopPath,
        steamMetaPath:
          data.steamMetaPath === undefined ? current.steamMetaPath : data.steamMetaPath,
        authMode: effectiveMode,
        steamUsername: effectiveUsername ?? null,
        steamPasswordEncrypted: encryption.steamPassword,
        gameServerAppId: data.gameServerAppId ?? current.gameServerAppId,
        workshopAppId: data.workshopAppId ?? current.workshopAppId,
        branch: data.branch ?? current.branch,
        branchPasswordEncrypted: encryption.branchPassword,
        steamWebApiKeyEncrypted: encryption.steamWebApiKey,
        updatedAt: new Date(),
      })
      .where(eq(steamSettings.id, 'default'))
      .run();

    await this.healthService.refresh();
    return await this.toDto(this.getOrCreateDefaultSettings());
  }

  async clearSession(): Promise<{ success: true; message: string }> {
    const steamCmdPath = requireSteamCmdPath(this.getOrCreateDefaultSettings().steamCmdPath);
    let clearedCount: number;
    try {
      ({ clearedCount } = await this.runner.clearSessionTokens(steamCmdPath));
    } catch (err) {
      throw new ServiceError(409, 'SESSION_CLEAR_FAILED', (err as Error).message);
    }

    this.storeSessionStatus('UNAUTHENTICATED');
    this.deps.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'UNAUTHENTICATED' });

    return {
      success: true,
      message: `Session tokens cleared successfully (${clearedCount} ${clearedCount === 1 ? 'file' : 'files'} removed).`,
    };
  }

  async startLogin(): Promise<{ success: true; message: string }> {
    const current = this.getOrCreateDefaultSettings();
    requireSteamCmdPath(current.steamCmdPath);
    if (current.authMode !== 'account' || !current.steamUsername) {
      throw new ServiceError(
        400,
        'STEAM_USERNAME_REQUIRED',
        'Dedicated Steam account mode and username are required to initiate authentication.',
      );
    }

    if (!current.steamPasswordEncrypted) {
      throw new ServiceError(
        400,
        'VALIDATION_FAILED',
        'No Steam account password stored in vault. Save credentials before authenticating.',
      );
    }

    const vaultKey = resolveVaultKey();
    try {
      await this.runner.spawnAuthenticatedLogin(current, vaultKey, status =>
        this.storeSessionStatus(status),
      );
    } catch (err: unknown) {
      throw this.taskFailure(err, 'Another Steam task is already in progress.');
    }
    return { success: true, message: 'Authentication process initiated.' };
  }

  async respondToChallenge(
    challengeId: string,
    code: string,
  ): Promise<{ success: true; message: string }> {
    try {
      this.runner.submitChallengeOtp(challengeId, code);
    } catch (err: unknown) {
      const error = err as CodedError;
      const errorCode = error.errorCode ?? 'CHALLENGE_PROCESS_INVALID';
      const status = errorCode === 'CHALLENGE_NOT_FOUND_OR_EXPIRED' ? 404 : 409;
      throw new ServiceError(status, errorCode, error.message ?? 'Failed to submit challenge OTP');
    }
    return { success: true, message: 'Challenge response submitted.' };
  }

  async abortChallenge(challengeId: string): Promise<{ success: true; message: string }> {
    try {
      this.runner.abortChallenge(challengeId);
    } catch (err: unknown) {
      const error = err as CodedError;
      throw new ServiceError(
        404,
        error.errorCode ?? 'CHALLENGE_NOT_FOUND_OR_EXPIRED',
        error.message ?? 'Failed to abort challenge',
      );
    }
    return { success: true, message: 'Challenge aborted.' };
  }

  async runDiagnostics(): Promise<SteamDiagnosticsResultDto> {
    const current = this.getOrCreateDefaultSettings();
    requireSteamCmdPath(current.steamCmdPath);
    const vaultKey = resolveVaultKey();

    try {
      const result = await this.runner.runDiagnostics(current, vaultKey, status =>
        this.storeSessionStatus(status),
      );

      if (result.connectionSuccess && current.authMode === 'account') {
        this.storeSessionStatus('AUTHENTICATED');
        this.deps.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'AUTHENTICATED' });
      }

      return result;
    } catch (err: unknown) {
      throw this.taskFailure(err, 'Task conflict');
    }
  }

  private taskFailure(err: unknown, conflictMessage: string): ServiceError {
    if (err instanceof ServiceError) return err;
    const error = err as CodedError;
    if (error.errorCode === 'TASK_CONCURRENCY_CONFLICT') {
      return new ServiceError(409, 'TASK_CONCURRENCY_CONFLICT', error.message ?? conflictMessage);
    }
    return new ServiceError(500, 'INTERNAL_SERVER_ERROR', (err as Error).message);
  }

  private storeSessionStatus(status: SteamSessionStatusType): void {
    this.deps.db
      .update(steamSettings)
      .set({ sessionStatus: status, updatedAt: new Date() })
      .where(eq(steamSettings.id, 'default'))
      .run();
  }

  private async toDto(row: SteamSettings): Promise<SteamSettingsDto> {
    const workshop = await this.paths.getVolumeCapacity(row.steamWorkshopPath);
    const meta = await this.paths.getVolumeCapacity(row.steamMetaPath);
    return mapSteamSettingsDetail(row, {
      workshop: workshop ?? undefined,
      meta: meta ?? undefined,
    });
  }

  /**
   * Rejects the first invalid path with the toast-level error code and a `fieldErrors` entry
   * for the offending input, so the client highlights and focuses it (user feedback contract).
   */
  private async validatePathPreconditions(data: UpdateSteamSettingsDto): Promise<void> {
    for (const { field, validate, fallbackCode, fallbackMessage } of STEAM_PATH_CHECKS) {
      const value = data[field];
      if (value == null) {
        continue;
      }
      const check = await validate(value, this.paths);
      if (!check.valid) {
        const errorCode = check.errorCode ?? fallbackCode;
        const message = check.message ?? fallbackMessage;
        throw new ServiceError(400, errorCode, message, {
          fieldErrors: { [field]: { code: errorCode, message } },
        });
      }
    }
  }

  private getOrCreateDefaultSettings(): SteamSettings {
    const { db } = this.deps;
    const existing = db.select().from(steamSettings).where(eq(steamSettings.id, 'default')).get();
    if (existing) {
      return existing;
    }

    const now = new Date();
    return db
      .insert(steamSettings)
      .values({
        id: 'default',
        authMode: 'anonymous',
        gameServerAppId: 223350,
        workshopAppId: 221100,
        branch: 'public',
        sessionStatus: 'UNAUTHENTICATED',
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
  }
}
