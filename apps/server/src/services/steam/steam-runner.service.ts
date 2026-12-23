import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';

import {
  isSafeSteamUsername,
  STEAM_AUTH_FAILED_EVENT,
  STEAM_AUTH_STATUS_EVENT,
  type SteamAuthFailedEventDto,
  type SteamDiagnosticsResultDto,
  type SteamSignInFailureCode,
} from '@aegis/api-contracts';
import type { SteamSettings } from '@aegis/database';

import { type SseHub, sseHub } from '../realtime/sse-hub';

import { SteamChallengeRegistry, type SteamSessionStatusType } from './steam-challenge';
import { passwordGetter } from './steam-password';
import { type SteamPathService, steamPathService } from './steam-path.service';
import {
  buildProbeArgs,
  describeFailure,
  isProbeConnected,
  parseSteamCmdVersion,
} from './steam-probe';
import { clearSteamSessionFiles, getSteamSessionDirs, hasSteamSession } from './steam-session-dir';
import {
  checkStorageFolder,
  requireSteamCmdPath,
  resolveSteamCmdBinary,
  steamCmdWorkingDir,
} from './steamcmd-paths';
import {
  runSteamCmdSession,
  type SteamCmdSessionResult,
  type SteamCmdSessionRun,
} from './steamcmd-session';
import {
  runSteamCmdSignIn,
  type SignInOptions,
  type SignInResult,
  type SignInRun,
} from './steamcmd-signin';

export type { ActiveChallenge, SteamSessionStatusType } from './steam-challenge';

type StartSignInOptions = Pick<
  SignInOptions,
  'binaryPath' | 'args' | 'cwd' | 'logs' | 'getPassword' | 'accountSignIn'
> & { onStatusChange?: (status: SteamSessionStatusType) => void };

const UNUSABLE_PASSWORD_REASON = 'The stored Steam password could not be decrypted';
const UNSAFE_USERNAME_REASON =
  'The stored Steam username is not valid. Enter the username again and save the settings';

export class SteamRunnerService {
  private readonly challenges: SteamChallengeRegistry;
  private activeDiagnosticProcess: ChildProcess | null = null;
  private isRunningOperation = false;

  constructor(
    private hub: SseHub = sseHub,
    private pathService: SteamPathService = steamPathService,
  ) {
    this.challenges = new SteamChallengeRegistry(hub);
  }

  public readonly resolveBinaryPath = resolveSteamCmdBinary;

  public isBusy(): boolean {
    return (
      this.isRunningOperation || this.challenges.size > 0 || this.activeDiagnosticProcess !== null
    );
  }

  private async validateAllPaths(settings: SteamSettings, logs: string[]) {
    const cmdVal = await this.pathService.validateSteamCmdPath(settings.steamCmdPath ?? '');
    const steamCmdValid = cmdVal.valid;
    logs.push(
      `[${new Date().toISOString()}] SteamCMD binary check: ${steamCmdValid ? 'VALID' : 'INVALID'} (${settings.steamCmdPath})`,
    );

    const check = (value: string | null, label: string) =>
      checkStorageFolder(this.pathService, value, label, logs);
    return {
      steamCmdValid,
      workshop: await check(settings.steamWorkshopPath, 'Workshop path'),
      meta: await check(settings.steamMetaPath, 'Meta path'),
    };
  }

  private readonly passwordGetter = passwordGetter;

  /** Refuses an account sign-in that must send a stored password that cannot be sent. */
  private rejectUnusablePassword(
    settings: SteamSettings,
    vaultKey: Buffer | undefined,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): boolean {
    if (this.passwordGetter(settings, vaultKey)()) {
      return false;
    }
    this.handleSignInFailure('STEAM_LOGIN_FAILED', UNUSABLE_PASSWORD_REASON, '', onStatusChange);
    this.releaseOperation();
    return true;
  }

  /** Refuses a username stored before the contract refused it, so it never reaches SteamCMD as a command. */
  private rejectUnsafeUsername(
    settings: SteamSettings,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): boolean {
    if (isSafeSteamUsername(settings.steamUsername ?? '')) {
      return false;
    }
    this.handleSignInFailure('STEAM_LOGIN_FAILED', UNSAFE_USERNAME_REASON, '', onStatusChange);
    this.releaseOperation();
    return true;
  }

  /** Runs the pre-spawn refusals of an account probe; returns the reason when one refused. */
  private refusedProbeReason(
    settings: SteamSettings,
    vaultKey: Buffer | undefined,
    hasSession: boolean,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): string | undefined {
    if (this.rejectUnsafeUsername(settings, onStatusChange)) {
      return UNSAFE_USERNAME_REASON;
    }
    if (
      !hasSession &&
      settings.steamPasswordEncrypted &&
      this.rejectUnusablePassword(settings, vaultKey, onStatusChange)
    ) {
      return UNUSABLE_PASSWORD_REASON;
    }
    return undefined;
  }

  private readonly buildProbeArgs = buildProbeArgs;

  private startSignIn(options: StartSignInOptions): { run: SignInRun; challengeId: string } {
    const { onStatusChange, ...driverOptions } = options;
    const challengeId = crypto.randomUUID();
    let run: SignInRun;
    try {
      run = this.spawnSignIn(driverOptions, challengeId, onStatusChange);
    } catch (err) {
      this.releaseOperation();
      throw err;
    }
    // The busy flag is released when SteamCMD has really ended, not when a result is reported.
    run.child.once('close', () => this.releaseOperation());
    run.child.once('error', () => this.releaseOperation());
    return { run, challengeId };
  }

  /** Holds the runner for a SteamCMD install, so no session or sign-in starts while files are replaced. */
  public beginInstall(): void {
    this.acquireOperation('SteamCMD is being installed.');
  }

  public endInstall(): void {
    this.releaseOperation();
  }

  private releaseOperation(): void {
    this.activeDiagnosticProcess = null;
    this.isRunningOperation = false;
  }

  /** Marks the runner busy in the same tick as the check, so two requests cannot both pass it. */
  private acquireOperation(message: string): void {
    if (this.isBusy()) {
      throw Object.assign(new Error(message), { errorCode: 'TASK_CONCURRENCY_CONFLICT' });
    }
    this.isRunningOperation = true;
  }

  private readonly failRun = (err: unknown): never => {
    this.releaseOperation();
    throw err;
  };

  private spawnSignIn(
    driverOptions: Omit<StartSignInOptions, 'onStatusChange'>,
    challengeId: string,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): SignInRun {
    const run: SignInRun = runSteamCmdSignIn({
      ...driverOptions,
      onSuccess: () => {
        onStatusChange?.('AUTHENTICATED');
        this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'AUTHENTICATED' });
        this.challenges.cleanup(challengeId);
      },
      onChallenge: type => {
        run.extendTimeout();
        this.challenges.detected(challengeId, type, run.child, onStatusChange);
      },
      onFailure: (code, reason) => {
        // An anonymous probe reports only in its result logs.
        if (driverOptions.accountSignIn) {
          this.handleSignInFailure(code, reason, challengeId, onStatusChange);
        }
      },
    });
    return run;
  }

  private handleSignInFailure(
    code: SteamSignInFailureCode,
    reason: string | undefined,
    challengeId: string,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): void {
    onStatusChange?.('UNAUTHENTICATED');
    this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'UNAUTHENTICATED' });
    const event: SteamAuthFailedEventDto = reason ? { code, reason } : { code };
    this.hub.broadcast(STEAM_AUTH_FAILED_EVENT, event);
    this.challenges.cleanup(challengeId);
  }

  private async executeChildProbe(options: StartSignInOptions): Promise<SignInResult> {
    const { run, challengeId } = this.startSignIn(options);
    this.activeDiagnosticProcess = run.child;
    try {
      return await run.done;
    } finally {
      this.challenges.cleanup(challengeId);
    }
  }

  /**
   * Executes connection and configuration diagnostics probe (REQ-07).
   */
  public async runDiagnostics(
    settings: SteamSettings,
    vaultKey?: Buffer,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): Promise<SteamDiagnosticsResultDto> {
    requireSteamCmdPath(settings.steamCmdPath);
    this.acquireOperation('Another Steam task or diagnostic run is currently in progress.');
    const logs: string[] = [];
    const timestamp = new Date().toISOString();
    logs.push(`[${timestamp}] Starting SteamCMD diagnostics probe`);

    const pathStats = await this.validateAllPaths(settings, logs).catch(this.failRun);
    if (!pathStats.steamCmdValid) {
      this.isRunningOperation = false;
      return {
        success: false,
        steamCmdValid: false,
        workshopPathWritable: pathStats.workshop.writable,
        workshopFreeBytes: pathStats.workshop.freeBytes,
        metaPathWritable: pathStats.meta.writable,
        metaFreeBytes: pathStats.meta.freeBytes,
        connectionSuccess: null,
        logs,
        timestamp,
      };
    }

    const binaryPath = await this.resolveBinaryPath(settings.steamCmdPath).catch(this.failRun);
    let connectionSuccess: boolean | null = null;
    let latencyMs: number | undefined;
    let steamCmdVersion: string | undefined;

    const hasPassword = Boolean(settings.steamPasswordEncrypted && vaultKey);
    const args = this.buildProbeArgs(settings, hasPassword);
    const accountSignIn = settings.authMode === 'account' && Boolean(settings.steamUsername);
    const hasSession = await getSteamSessionDirs(binaryPath)
      .then(dirs => hasSteamSession(dirs, settings.steamUsername ?? ''))
      .catch(this.failRun);
    logs.push(`[${new Date().toISOString()}] Saved session found: ${hasSession ? 'yes' : 'no'}`);
    logs.push(
      `[${new Date().toISOString()}] Executing probe: ${binaryPath} +login [mode=${settings.authMode}] +quit`,
    );

    const cwd = await steamCmdWorkingDir(settings.steamMetaPath, binaryPath).catch(this.failRun);
    const startTime = Date.now();
    try {
      const refused = accountSignIn
        ? this.refusedProbeReason(settings, vaultKey, hasSession, onStatusChange)
        : undefined;
      if (refused) {
        throw new Error(refused);
      }
      const execResult = await this.executeChildProbe({
        binaryPath,
        args,
        cwd,
        logs,
        getPassword:
          accountSignIn && !hasSession ? this.passwordGetter(settings, vaultKey) : undefined,
        accountSignIn,
        onStatusChange,
      });

      latencyMs = Date.now() - startTime;
      logs.push(
        `[${new Date().toISOString()}] SteamCMD exited with code ${execResult.code} (${latencyMs}ms)`,
      );

      steamCmdVersion = parseSteamCmdVersion(execResult.output) ?? steamCmdVersion;

      connectionSuccess = !execResult.failure && isProbeConnected(execResult);
      if (execResult.failure) {
        logs.push(`[${new Date().toISOString()}] ${describeFailure(execResult)}`);
      }
    } catch (err) {
      logs.push(`[${new Date().toISOString()}] Diagnostics error: ${(err as Error).message}`);
    }

    return {
      success:
        pathStats.steamCmdValid &&
        pathStats.workshop.ok &&
        pathStats.meta.ok &&
        connectionSuccess === true,
      steamCmdValid: pathStats.steamCmdValid,
      steamCmdVersion,
      workshopPathWritable: pathStats.workshop.writable,
      workshopFreeBytes: pathStats.workshop.freeBytes,
      metaPathWritable: pathStats.meta.writable,
      metaFreeBytes: pathStats.meta.freeBytes,
      connectionSuccess,
      latencyMs,
      logs,
      timestamp,
    };
  }

  private async prepareLogin(
    settings: SteamSettings,
  ): Promise<{ binaryPath: string; hasSession: boolean; cwd: string }> {
    const binaryPath = await this.resolveBinaryPath(settings.steamCmdPath);
    const hasSession = await hasSteamSession(
      await getSteamSessionDirs(binaryPath),
      settings.steamUsername ?? '',
    );
    const cwd = await steamCmdWorkingDir(settings.steamMetaPath, binaryPath);
    return { binaryPath, hasSession, cwd };
  }

  /**
   * Spawns an interactive authenticated SteamCMD run and monitors for 2FA prompts (REQ-05).
   */
  public async spawnAuthenticatedLogin(
    settings: SteamSettings,
    vaultKey: Buffer,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): Promise<void> {
    this.acquireOperation('Another Steam task is currently active.');
    if (this.rejectUnsafeUsername(settings, onStatusChange)) {
      return;
    }
    const { binaryPath, hasSession, cwd } = await this.prepareLogin(settings).catch(this.failRun);
    if (
      !hasSession &&
      settings.steamPasswordEncrypted &&
      this.rejectUnusablePassword(settings, vaultKey, onStatusChange)
    ) {
      return;
    }
    const args = ['+login', settings.steamUsername || '', '+quit'];
    if (!settings.steamPasswordEncrypted) {
      args.unshift('+@NoPromptForPassword', '1');
    }

    const { run, challengeId } = this.startSignIn({
      binaryPath,
      args,
      cwd,
      logs: [],
      getPassword: hasSession ? undefined : this.passwordGetter(settings, vaultKey),
      accountSignIn: true,
      onStatusChange,
    });

    void run.done.then(
      () => this.challenges.cleanup(challengeId),
      () => {
        this.handleSignInFailure(
          'STEAM_LOGIN_FAILED',
          'SteamCMD could not be started',
          challengeId,
          onStatusChange,
        );
      },
    );
  }

  public submitChallengeOtp(challengeId: string, code: string): void {
    this.challenges.submitOtp(challengeId, code);
  }

  public abortChallenge(challengeId: string): void {
    this.challenges.abort(challengeId);
  }

  public async clearSessionTokens(
    steamCmdPath: string | null,
  ): Promise<{ success: boolean; clearedCount: number }> {
    const dirs = await getSteamSessionDirs(await this.resolveBinaryPath(steamCmdPath));
    try {
      return { success: true, clearedCount: await clearSteamSessionFiles(dirs) };
    } catch (err) {
      const error = new Error(`Failed to clear session tokens: ${(err as Error).message}`);
      (error as unknown as { errorCode: string }).errorCode = 'SESSION_CLEAR_FAILED';
      throw error;
    }
  }

  private async prepareSession(params: {
    settings: SteamSettings;
    vaultKey?: Buffer;
    forceAnonymous?: boolean;
    onStatusChange?: (status: SteamSessionStatusType) => void;
  }): Promise<{ binaryPath: string; useAccount: boolean; hasSession: boolean; cwd: string }> {
    const { settings, vaultKey, forceAnonymous, onStatusChange } = params;
    const binaryPath = await this.resolveBinaryPath(settings.steamCmdPath);
    const useAccount =
      !forceAnonymous && settings.authMode === 'account' && Boolean(settings.steamUsername);

    let hasSession = false;
    if (useAccount) {
      if (this.rejectUnsafeUsername(settings, onStatusChange)) {
        throw Object.assign(new Error(UNSAFE_USERNAME_REASON), { errorCode: 'STEAM_LOGIN_FAILED' });
      }
      hasSession = await hasSteamSession(
        await getSteamSessionDirs(binaryPath),
        settings.steamUsername ?? '',
      );
      if (
        !hasSession &&
        settings.steamPasswordEncrypted &&
        this.rejectUnusablePassword(settings, vaultKey, onStatusChange)
      ) {
        throw Object.assign(new Error(UNUSABLE_PASSWORD_REASON), {
          errorCode: 'STEAM_LOGIN_FAILED',
        });
      }
    }
    const cwd = await steamCmdWorkingDir(settings.steamMetaPath, binaryPath);
    return { binaryPath, useAccount, hasSession, cwd };
  }

  /**
   * Executes a single-session SteamCMD command sequence (mod downloads, server update/verify,
   * `app_info_print`) reusing this runner's Steam Guard challenge registry, password decryption,
   * secret redaction, and single-flight concurrency lock.
   */
  public async runSession(params: {
    settings: SteamSettings;
    vaultKey?: Buffer;
    /** Commands placed before `+login` (e.g. `+force_install_dir <dir>`). */
    preLoginArgs?: string[];
    /** Commands placed after `+login <user>` and before `+quit`. */
    commands: string[];
    /** Secrets present in `commands`; redacted from every line and the returned output. */
    secrets?: string[];
    forceAnonymous?: boolean;
    signal?: AbortSignal;
    onLine?: (line: string) => void;
    onStatusChange?: (status: SteamSessionStatusType) => void;
  }): Promise<SteamCmdSessionResult> {
    const {
      settings,
      vaultKey,
      preLoginArgs = [],
      commands,
      secrets,
      forceAnonymous,
      signal,
      onLine,
      onStatusChange,
    } = params;

    this.acquireOperation('Another Steam task is currently active.');
    // Any rejection before the spawn must free the runner, or it stays busy until restart.
    const { binaryPath, useAccount, hasSession, cwd } = await this.prepareSession({
      settings,
      vaultKey,
      forceAnonymous,
      onStatusChange,
    }).catch(this.failRun);

    const args: string[] = ['+@ShutdownOnFailedCommand', '1'];
    if (useAccount && !settings.steamPasswordEncrypted) {
      args.push('+@NoPromptForPassword', '1');
    }
    args.push(...preLoginArgs);
    args.push('+login', useAccount ? (settings.steamUsername ?? 'anonymous') : 'anonymous');
    args.push(...commands, '+quit');

    const challengeId = crypto.randomUUID();

    let run: SteamCmdSessionRun;
    try {
      run = runSteamCmdSession({
        binaryPath,
        args,
        cwd,
        accountSignIn: useAccount,
        secrets,
        getPassword:
          useAccount && !hasSession ? this.passwordGetter(settings, vaultKey) : undefined,
        signal,
        onLine,
        onLoginSuccess: () => {
          if (useAccount) {
            onStatusChange?.('AUTHENTICATED');
            this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'AUTHENTICATED' });
          }
          this.challenges.cleanup(challengeId);
        },
        onChallenge: type => {
          run.extendLoginTimeout();
          this.challenges.detected(challengeId, type, run.child, onStatusChange);
        },
        onLoginFailure: (code, reason) => {
          if (useAccount) {
            this.handleSignInFailure(code, reason, challengeId, onStatusChange);
          }
        },
      });
    } catch (err) {
      this.releaseOperation();
      throw err;
    }

    this.activeDiagnosticProcess = run.child;
    run.child.once('close', () => this.releaseOperation());
    run.child.once('error', () => this.releaseOperation());

    try {
      return await run.done;
    } finally {
      this.challenges.cleanup(challengeId);
    }
  }
}

export const steamRunnerService = new SteamRunnerService();
