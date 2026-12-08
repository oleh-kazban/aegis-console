import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  isSafeSteamUsername,
  STEAM_AUTH_CHALLENGE_EVENT,
  STEAM_AUTH_CHALLENGE_EXPIRED_EVENT,
  STEAM_AUTH_FAILED_EVENT,
  STEAM_AUTH_STATUS_EVENT,
  STEAM_GUARD_TIMEOUT_SECONDS,
  type SteamAuthFailedEventDto,
  type SteamChallengeType,
  type SteamDiagnosticsResultDto,
  type SteamSignInFailureCode,
} from '@aegis/api-contracts';
import { decryptVaultSecret, type SteamSettings } from '@aegis/database';

import { type SseHub, sseHub } from '../realtime/sse-hub';

import { pathExists } from './steam-fs';
import { type SteamPathService, steamPathService } from './steam-path.service';
import { clearSteamSessionFiles, getSteamSessionDirs, hasSteamSession } from './steam-session-dir';
import {
  killSteamCmd,
  runSteamCmdSignIn,
  type SignInOptions,
  type SignInResult,
  type SignInRun,
} from './steamcmd-signin';

export type SteamSessionStatusType =
  'UNAUTHENTICATED' | 'AUTHENTICATED' | 'CHALLENGE_REQUIRED' | 'EXPIRED';

export interface ActiveChallenge {
  challengeId: string;
  type: SteamChallengeType;
  process: ChildProcess;
  timeoutTimer: NodeJS.Timeout;
  createdAt: number;
  timeoutSeconds: number;
}

type StartSignInOptions = Pick<
  SignInOptions,
  'binaryPath' | 'args' | 'cwd' | 'logs' | 'getPassword' | 'accountSignIn'
> & { onStatusChange?: (status: SteamSessionStatusType) => void };

const UNUSABLE_PASSWORD_REASON = 'The stored Steam password could not be decrypted';
const UNSAFE_USERNAME_REASON =
  'The stored Steam username is not valid. Enter the username again and save the settings';

function formatFreeGb(freeBytes: number | null): string {
  return freeBytes === null
    ? 'free space unknown'
    : `${(freeBytes / 1024 ** 3).toFixed(2)} GB free`;
}

export class SteamRunnerService {
  private activeChallenges = new Map<string, ActiveChallenge>();
  private activeDiagnosticProcess: ChildProcess | null = null;
  private isRunningOperation = false;

  constructor(
    private hub: SseHub = sseHub,
    private pathService: SteamPathService = steamPathService,
  ) {}

  public async resolveBinaryPath(configuredPath: string): Promise<string> {
    const resolved = path.resolve(configuredPath);
    try {
      if ((await fs.promises.stat(resolved)).isDirectory()) {
        const winExe = path.join(resolved, 'steamcmd.exe');
        if (await pathExists(winExe)) return winExe;
        const shExe = path.join(resolved, 'steamcmd.sh');
        if (await pathExists(shExe)) return shExe;
      }
    } catch (err) {
      // an absent path resolves to itself; any other failure is real
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err;
    }
    return resolved;
  }

  public isBusy(): boolean {
    return (
      this.isRunningOperation ||
      this.activeChallenges.size > 0 ||
      this.activeDiagnosticProcess !== null
    );
  }

  private async validateAllPaths(settings: SteamSettings, logs: string[]) {
    const cmdVal = await this.pathService.validateSteamCmdPath(settings.steamCmdPath);
    const steamCmdValid = cmdVal.valid;
    logs.push(
      `[${new Date().toISOString()}] SteamCMD binary check: ${steamCmdValid ? 'VALID' : 'INVALID'} (${settings.steamCmdPath})`,
    );

    const workshopVal = await this.pathService.validateStoragePath(settings.steamWorkshopPath);
    const workshopWritable = workshopVal.valid;
    const workshopFreeBytes =
      workshopVal.freeBytes ??
      (await this.pathService.getAvailableDiskSpace(settings.steamWorkshopPath)) ??
      null;
    logs.push(
      `[${new Date().toISOString()}] Workshop path check: ${workshopWritable ? 'WRITABLE' : 'UNWRITABLE'} (${formatFreeGb(workshopFreeBytes)})`,
    );

    const metaVal = await this.pathService.validateStoragePath(settings.steamMetaPath);
    const metaWritable = metaVal.valid;
    const metaFreeBytes =
      metaVal.freeBytes ??
      (await this.pathService.getAvailableDiskSpace(settings.steamMetaPath)) ??
      null;
    logs.push(
      `[${new Date().toISOString()}] Meta path check: ${metaWritable ? 'WRITABLE' : 'UNWRITABLE'} (${formatFreeGb(metaFreeBytes)})`,
    );

    return {
      steamCmdValid,
      workshopWritable,
      workshopFreeBytes,
      metaWritable,
      metaFreeBytes,
    };
  }

  private passwordGetter(settings: SteamSettings, vaultKey?: Buffer): () => string | null {
    return () => {
      if (!settings.steamPasswordEncrypted || !vaultKey) {
        return null;
      }
      try {
        const password = decryptVaultSecret(settings.steamPasswordEncrypted, vaultKey);
        // A line break would put the rest of the password on standard input as a second line.
        return /[\r\n]/.test(password) ? null : password;
      } catch {
        // No password is passed on; the vault error text is not logged because it can contain key material.
        return null;
      }
    };
  }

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

  private buildProbeArgs(settings: SteamSettings, hasPassword: boolean): string[] {
    const args: string[] = ['+@ShutdownOnFailedCommand', '1'];
    if (!hasPassword) {
      args.push('+@NoPromptForPassword', '1');
    }
    if (settings.authMode !== 'account' || !settings.steamUsername) {
      args.push('+login', 'anonymous', '+quit');
    } else {
      args.push('+login', settings.steamUsername, '+quit');
    }
    return args;
  }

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

  private releaseOperation(): void {
    this.activeDiagnosticProcess = null;
    this.isRunningOperation = false;
  }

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
        this.cleanupChallenge(challengeId);
      },
      onChallenge: type => {
        run.extendTimeout();
        this.handleChallengeDetected(challengeId, type, run.child, onStatusChange);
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
    this.cleanupChallenge(challengeId);
  }

  private async executeChildProbe(options: StartSignInOptions): Promise<SignInResult> {
    const { run, challengeId } = this.startSignIn(options);
    this.activeDiagnosticProcess = run.child;
    try {
      return await run.done;
    } finally {
      this.cleanupChallenge(challengeId);
    }
  }

  private describeFailure(result: SignInResult): string {
    if (result.failure === 'STEAM_LOGIN_FAILED') {
      return `Sign-in failed: STEAM_LOGIN_FAILED (${result.reason ?? ''})`;
    }
    return `Sign-in failed: ${result.failure}`;
  }

  /**
   * Executes connection and configuration diagnostics probe (REQ-07).
   */
  public async runDiagnostics(
    settings: SteamSettings,
    vaultKey?: Buffer,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): Promise<SteamDiagnosticsResultDto> {
    if (this.isBusy()) {
      const error = new Error('Another Steam task or diagnostic run is currently in progress.');
      (error as unknown as { errorCode: string }).errorCode = 'TASK_CONCURRENCY_CONFLICT';
      throw error;
    }

    this.isRunningOperation = true;
    const logs: string[] = [];
    const timestamp = new Date().toISOString();
    logs.push(`[${timestamp}] Starting SteamCMD diagnostics probe`);

    const pathStats = await this.validateAllPaths(settings, logs);
    if (!pathStats.steamCmdValid) {
      this.isRunningOperation = false;
      return {
        success: false,
        steamCmdValid: false,
        workshopPathWritable: pathStats.workshopWritable,
        workshopFreeBytes: pathStats.workshopFreeBytes,
        metaPathWritable: pathStats.metaWritable,
        metaFreeBytes: pathStats.metaFreeBytes,
        connectionSuccess: false,
        logs,
        timestamp,
      };
    }

    const binaryPath = await this.resolveBinaryPath(settings.steamCmdPath);
    let connectionSuccess = false;
    let latencyMs: number | undefined;
    let steamCmdVersion: string | undefined;

    const hasPassword = Boolean(settings.steamPasswordEncrypted && vaultKey);
    const args = this.buildProbeArgs(settings, hasPassword);
    const accountSignIn = settings.authMode === 'account' && Boolean(settings.steamUsername);
    const hasSession = await hasSteamSession(
      await getSteamSessionDirs(binaryPath),
      settings.steamUsername ?? '',
    );
    logs.push(`[${new Date().toISOString()}] Saved session found: ${hasSession ? 'yes' : 'no'}`);
    logs.push(
      `[${new Date().toISOString()}] Executing probe: ${binaryPath} +login [mode=${settings.authMode}] +quit`,
    );

    const startTime = Date.now();
    try {
      const refused = accountSignIn
        ? this.refusedProbeReason(settings, vaultKey, hasSession, onStatusChange)
        : undefined;
      if (refused) {
        throw new Error(refused);
      }
      const cwd = (await pathExists(settings.steamMetaPath)) ? settings.steamMetaPath : undefined;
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

      const versionMatch =
        execResult.output.match(/Steam Console Client \(c\) Valve Corporation - build (\d+)/i) ||
        execResult.output.match(/SteamCMD version\s+([^\r\n]+)/i);
      if (versionMatch) {
        steamCmdVersion = versionMatch[1];
      }

      if (execResult.failure) {
        logs.push(`[${new Date().toISOString()}] ${this.describeFailure(execResult)}`);
      } else if (
        execResult.output.includes('Waiting for user info...OK') ||
        execResult.output.includes('Logged in OK') ||
        execResult.output.includes('Connecting anonymously to Steam Public...OK') ||
        execResult.code === 0
      ) {
        connectionSuccess = true;
      }
    } catch (err) {
      logs.push(`[${new Date().toISOString()}] Diagnostics error: ${(err as Error).message}`);
    }

    return {
      success:
        pathStats.steamCmdValid &&
        pathStats.workshopWritable &&
        pathStats.metaWritable &&
        connectionSuccess,
      steamCmdValid: pathStats.steamCmdValid,
      steamCmdVersion,
      workshopPathWritable: pathStats.workshopWritable,
      workshopFreeBytes: pathStats.workshopFreeBytes,
      metaPathWritable: pathStats.metaWritable,
      metaFreeBytes: pathStats.metaFreeBytes,
      connectionSuccess,
      latencyMs,
      logs,
      timestamp,
    };
  }

  /**
   * Spawns an interactive authenticated SteamCMD run and monitors for 2FA prompts (REQ-05).
   */
  public async spawnAuthenticatedLogin(
    settings: SteamSettings,
    vaultKey: Buffer,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): Promise<void> {
    if (this.isBusy()) {
      const error = new Error('Another Steam task is currently active.');
      (error as unknown as { errorCode: string }).errorCode = 'TASK_CONCURRENCY_CONFLICT';
      throw error;
    }

    this.isRunningOperation = true;
    if (this.rejectUnsafeUsername(settings, onStatusChange)) {
      return;
    }
    const binaryPath = await this.resolveBinaryPath(settings.steamCmdPath);
    const hasSession = await hasSteamSession(
      await getSteamSessionDirs(binaryPath),
      settings.steamUsername ?? '',
    );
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
      cwd: (await pathExists(settings.steamMetaPath)) ? settings.steamMetaPath : undefined,
      logs: [],
      getPassword: hasSession ? undefined : this.passwordGetter(settings, vaultKey),
      accountSignIn: true,
      onStatusChange,
    });

    void run.done.then(
      () => this.cleanupChallenge(challengeId),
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

  private handleChallengeDetected(
    challengeId: string,
    type: SteamChallengeType,
    process: ChildProcess,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): void {
    if (this.activeChallenges.has(challengeId)) {
      return;
    }

    const timeoutSeconds = STEAM_GUARD_TIMEOUT_SECONDS;
    const createdAt = Date.now();

    const timeoutTimer = setTimeout(() => {
      this.expireChallenge(challengeId, onStatusChange);
    }, timeoutSeconds * 1000);

    this.activeChallenges.set(challengeId, {
      challengeId,
      type,
      process,
      timeoutTimer,
      createdAt,
      timeoutSeconds,
    });

    if (onStatusChange) onStatusChange('CHALLENGE_REQUIRED');
    this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'CHALLENGE_REQUIRED' });

    this.hub.broadcast(STEAM_AUTH_CHALLENGE_EVENT, {
      challengeId,
      type,
      timeoutSeconds,
      createdAt: new Date(createdAt).toISOString(),
    });
  }

  public submitChallengeOtp(challengeId: string, code: string): void {
    const challenge = this.activeChallenges.get(challengeId);

    if (!challenge) {
      const err = new Error('Challenge session not found or has expired.');
      (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_NOT_FOUND_OR_EXPIRED';
      throw err;
    }

    const { process } = challenge;
    if (process.killed || !process.stdin || process.stdin.destroyed || !process.stdin.writable) {
      this.cleanupChallenge(challengeId);
      const err = new Error('SteamCMD process has already exited or stdin is unwritable.');
      (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_PROCESS_INVALID';
      throw err;
    }

    process.stdin.write(`${code.trim()}\n`);
  }

  public abortChallenge(challengeId: string): void {
    const challenge = this.activeChallenges.get(challengeId);
    if (!challenge) {
      const err = new Error('Challenge session not found or has expired.');
      (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_NOT_FOUND_OR_EXPIRED';
      throw err;
    }

    killSteamCmd(challenge.process);

    this.cleanupChallenge(challengeId);
    this.hub.broadcast(STEAM_AUTH_CHALLENGE_EXPIRED_EVENT, { challengeId });
  }

  private expireChallenge(
    challengeId: string,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): void {
    const challenge = this.activeChallenges.get(challengeId);
    if (challenge) {
      killSteamCmd(challenge.process);
      this.cleanupChallenge(challengeId);
      if (onStatusChange) onStatusChange('EXPIRED');
      this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'EXPIRED' });
      this.hub.broadcast(STEAM_AUTH_CHALLENGE_EXPIRED_EVENT, { challengeId });
    }
  }

  private cleanupChallenge(challengeId: string): void {
    const challenge = this.activeChallenges.get(challengeId);
    if (challenge) {
      clearTimeout(challenge.timeoutTimer);
      this.activeChallenges.delete(challengeId);
    }
  }

  public async clearSessionTokens(
    steamCmdPath: string,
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
}

export const steamRunnerService = new SteamRunnerService();
