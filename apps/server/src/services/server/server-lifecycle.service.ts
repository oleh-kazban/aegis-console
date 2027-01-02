import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';

import {
  type ApiErrorCode,
  type ApiErrorParams,
  cancelledWarning,
  defaultRestartWarning,
  defaultStopWarning,
  FINAL_WARNING_SEC,
  type LaunchPlatform,
  SERVER_EXIT_REASON,
  SERVER_RESTART_FAILED_EVENT,
  SERVER_STATUS,
  SERVER_STATUS_CHANGED_EVENT,
  SERVER_STOP_FAILED_EVENT,
  type ServerAutoStartProblemDto,
  type ServerExitReason,
  type ServerLastExitDto,
  type ServerPendingStopDto,
  type ServerRestartFailedEventDto,
  type ServerRuntimeDto,
  type ServerStatus,
  type ServerStatusChangedEventDto,
  type ServerStopFailedEventDto,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  type DsmDatabase,
  type NewServer,
  type Server,
  type ServerMod,
  serverMods,
  serverRestartSchedules,
  servers,
} from '@aegis/database';
import {
  type ProcessExit,
  type ProcessIdentity,
  type ProcessManager,
  ProcessSpawnError,
} from '@aegis/platform';
import { BattlEyeRconClient, type RconCommandResult, type RconLoginResult } from '@aegis/rcon';

import { createInitSequenceCheck, hasCleanShutdown } from '../logs/server-readiness';
import { queryA2sInfo } from '../query/a2s-info.client';

import { battlEyeConfigService } from './battleye-config.service';
import { buildLaunchCommandPreview, resolveLaunchPlatform } from './launch-command.service';
import { resolveModFolders } from './mod-folders';
import { SCHEDULED_RUN_GRACE_MS } from './restart-occurrence';
import { decryptServerSecrets } from './server-secrets';

/** Default pause between two readiness checks of a `starting` server (DSM-00191). */
export const DEFAULT_READY_POLL_MS = 2_000;
/** Longest a single readiness check may wait for the game server's answer. */
const READY_PROBE_TIMEOUT_MS = 1_500;

/** Default liveness poll for tracked processes (catches exits of re-adopted processes). */
export const DEFAULT_POLL_INTERVAL_MS = 5_000;
/** The crash-loop window: older automatic restarts no longer count (DSM-00418). */
export const AUTO_RESTART_WINDOW_MS = 600_000;
/**
 * Default watchdog after RCON #shutdown before the process is force-killed (DSM-00163). Long on
 * purpose: DayZ saves its persistence while shutting down, and a kill mid-save rolls it back.
 */
export const DEFAULT_STOP_TIMEOUT_MS = 60_000;
/** RCON command that makes DayZ save persistence and exit. */
export const RCON_SHUTDOWN_COMMAND = '#shutdown';
/** RCON command prefix that broadcasts a message to every player (DSM-00167). */
export const RCON_SAY_ALL_COMMAND = 'say -1';

/** API error code carried by a thrown error (LifecycleError, ConfigStorageError), or `fallback`. */
function errorCodeOf(error: unknown, fallback: string): string {
  const code = (error as { errorCode?: unknown } | null)?.errorCode;
  return typeof code === 'string' ? code : fallback;
}

const ACTIVE: ServerStatus[] = [
  SERVER_STATUS.STARTING,
  SERVER_STATUS.RUNNING,
  SERVER_STATUS.STOPPING,
];

export const STARTABLE: ServerStatus[] = [SERVER_STATUS.STOPPED, SERVER_STATUS.FAILED];

export type LifecycleLogger = Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;

/** Whether the game server answers on its query port; any failure means "not yet". */
export type ReadinessProbe = (queryPort: number) => Promise<boolean>;

export const a2sReadinessProbe: ReadinessProbe = port =>
  queryA2sInfo({ host: '127.0.0.1', port, timeoutMs: READY_PROBE_TIMEOUT_MS }).then(
    () => true,
    () => false,
  );

export interface ServerLifecycleOptions {
  /** Pause between readiness checks while a server is `starting` (default 2 s). */
  readyPollMs?: number;
  /** Tells whether a started server answers yet; defaults to an A2S_INFO query (DSM-00191). */
  readinessProbe?: ReadinessProbe;
  /** Watchdog after #shutdown before force-killing (default 60 s). */
  stopTimeoutMs?: number;
  pollIntervalMs?: number;
  platform?: LaunchPlatform;
  clock?: () => number;
  logger?: LifecycleLogger;
  /** Event sink, e.g. the SSE hub (`server.status.changed`, `server.stop.failed`). */
  broadcast?: (
    event: string,
    data: ServerStatusChangedEventDto | ServerStopFailedEventDto | ServerRestartFailedEventDto,
  ) => void;
  /** Optional hook run after a server reaches `stopped`; never awaited by a stop or restart. */
  onServerStopped?: (serverId: string) => Promise<void>;
  /** A crash, or a failed automatic start, after it is stored (DSM-00418). */
  onUnexpectedExit?: (serverId: string) => void;
}

/** Who asks for a start: an operator, a restart, or Aegis on its own. */
export type StartOrigin = 'user' | 'restart' | 'auto-restart' | 'auto-boot';

export interface GracefulStopOptions {
  /** 0 (default) stops now; otherwise players are warned and the stop runs later (DSM-00167). */
  delaySec?: number;
  /** Replaces the default in-game warning. */
  message?: string;
  /** Daily restart schedule that asks for the countdown; absent for an operator's request. */
  scheduleId?: string;
}

export interface ReconcileResult {
  /** Servers whose owed start reconciliation is completing. */
  handled: Set<string>;
  /** Servers whose tracked process could not be checked. */
  unchecked: Set<string>;
}

export interface EditLockGuard {
  assertNoActiveEditLock(serverId: string): void;
}

/** The part of an RCON client the graceful stop needs (BattlEyeRconClient implements it). */
export interface RconSession {
  login(): Promise<RconLoginResult>;
  command(text: string): Promise<RconCommandResult>;
  close(): Promise<void>;
}

export type RconSessionFactory = (target: {
  host: string;
  port: number;
  password: string;
}) => RconSession;

export interface ServerLifecycleDeps {
  db: DsmDatabase;
  sqlite: DatabaseInstance['sqlite'];
  processes: ProcessManager;
  locks: EditLockGuard;
  /** Defaults to a real BattlEye RCON client. */
  rcon?: RconSessionFactory;
  /** Records a `serverDZ.cfg` edited outside Aegis before a start (R-SYNC-5). */
  configSync?: { recordExternalChange(server: Server): void };
  /** Where replaced BattlEye files are backed up; without it a start writes no BattlEye config. */
  configBackupDir?: string;
  /** True while a running SteamCMD task targets the server or writes one of its Workshop mods. */
  steamCmdBlocks?: (serverId: string, workshopIds: readonly string[]) => boolean;
  /** Throws while a backup, restore or wipe holds the server's files, or one is unfinished. */
  assertFilesFree?: (serverId: string) => void;
  /** The backup of a scheduled restart, between its stop and its start; must never reject. */
  backupBeforeRestart?: (serverId: string) => Promise<void>;
}

/** RCON bound to all interfaces is reached through loopback (DSM runs on the game host). */
export function rconConnectHost(rconIp: string): string {
  return rconIp === '0.0.0.0' ? '127.0.0.1' : rconIp;
}

const LIFECYCLE_STATUS_CODES: Partial<Record<ApiErrorCode, number>> = {
  SERVER_NOT_FOUND: 404,
  SERVER_ALREADY_RUNNING: 409,
  SERVER_TRANSITION_IN_PROGRESS: 409,
  SERVER_NOT_RUNNING: 409,
  SERVER_LAUNCH_NOT_READY: 422,
  SERVER_START_FAILED: 422,
  SERVER_STOP_FAILED: 500,
  SERVER_RCON_NOT_CONFIGURED: 409,
  SERVER_RCON_UNREACHABLE: 502,
  SERVER_RCON_LOGIN_FAILED: 502,
  SERVER_STOP_ALREADY_PENDING: 409,
  SERVER_STOP_NOT_PENDING: 409,
  SERVER_STEAMCMD_TASK_RUNNING: 409,
};

export class LifecycleError extends Error {
  readonly statusCode: number;

  constructor(
    readonly errorCode: ApiErrorCode,
    message: string,
    readonly params?: ApiErrorParams,
  ) {
    super(message);
    this.name = 'LifecycleError';
    this.statusCode = LIFECYCLE_STATUS_CODES[errorCode] ?? 500;
  }
}

export function toServerRuntime(
  server: Pick<Server, 'processPid' | 'processStartedAt'>,
): ServerRuntimeDto | null {
  if (server.processPid === null || server.processStartedAt === null) {
    return null;
  }
  return { pid: server.processPid, startedAt: server.processStartedAt.toISOString() };
}

export function toServerLastExit(
  server: Pick<Server, 'lastExitReason' | 'lastExitCode' | 'lastExitSignal' | 'lastExitAt'>,
): ServerLastExitDto | null {
  if (server.lastExitReason === null || server.lastExitAt === null) {
    return null;
  }
  return {
    reason: server.lastExitReason,
    exitCode: server.lastExitCode,
    signal: server.lastExitSignal,
    at: server.lastExitAt.toISOString(),
  };
}

export function toServerPendingStop(
  server: Pick<Server, 'pendingStopAt' | 'pendingStopRequestedAt'>,
): ServerPendingStopDto | null {
  if (server.pendingStopAt === null || server.pendingStopRequestedAt === null) {
    return null;
  }
  return {
    executeAt: server.pendingStopAt.toISOString(),
    requestedAt: server.pendingStopRequestedAt.toISOString(),
  };
}

const CLEARED_PENDING_STOP = {
  pendingStopAt: null,
  pendingStopRequestedAt: null,
  pendingStopScheduleId: null,
} satisfies Partial<NewServer>;

const CLEARED_RUNTIME = {
  processPid: null,
  processStartToken: null,
  processStartedAt: null,
} satisfies Partial<NewServer>;

function identityOf(server: Server): ProcessIdentity | null {
  return server.processPid !== null && server.processStartToken !== null
    ? { pid: server.processPid, startToken: server.processStartToken }
    : null;
}

function sameIdentity(a: ProcessIdentity, b: ProcessIdentity): boolean {
  return a.pid === b.pid && a.startToken === b.startToken;
}

interface WatchEntry {
  identity: ProcessIdentity;
  readyTimer: ReturnType<typeof setTimeout> | null;
  /** Whether this run's mission has finished loading (DSM-00365); made at the first answer. */
  initFinished?: () => Promise<boolean>;
  /** Graceful-stop watchdog (DSM-00163). */
  stopTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * Owns every server status transition (DSM-00162): start, force-stop, readiness check, crash
 * detection, and re-adoption of processes that survived a DSM restart. SQLite is the source of
 * truth; transitions are conditional updates so concurrent requests cannot both win (GUARD-01).
 * Closing the service never stops game servers (DSM-00160 D1).
 */
export class ServerLifecycleService {
  private readonly watched = new Map<string, WatchEntry>();
  /**
   * Delayed graceful stops waiting to run (DSM-00167), with their countdown warnings; the row in
   * SQLite is the source of truth.
   */
  private readonly pendingStopTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
  /** Servers whose pending stop is running right now. */
  private readonly executingStops = new Set<string>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  /** Starts between the spawn and the stored pid, and exits being applied; `close` waits. */
  private readonly inFlight = new Set<Promise<unknown>>();
  private closing = false;
  private readonly readyPollMs: number;
  private readonly readinessProbe: ReadinessProbe;
  private readonly stopTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly platform: LaunchPlatform;
  private readonly clock: () => number;

  private readonly db: DsmDatabase;
  private readonly sqlite: DatabaseInstance['sqlite'];
  private readonly processes: ProcessManager;
  private readonly locks: EditLockGuard;
  private readonly rcon: RconSessionFactory;
  private readonly configSync: ServerLifecycleDeps['configSync'];
  private readonly configBackupDir: string | undefined;
  private readonly steamCmdBlocks: ServerLifecycleDeps['steamCmdBlocks'];
  private readonly assertFilesFree: ServerLifecycleDeps['assertFilesFree'];
  private readonly backupBeforeRestart: ServerLifecycleDeps['backupBeforeRestart'];

  constructor(
    deps: ServerLifecycleDeps,
    private readonly options: ServerLifecycleOptions = {},
  ) {
    ({ db: this.db, sqlite: this.sqlite, processes: this.processes, locks: this.locks } = deps);
    this.configSync = deps.configSync;
    this.configBackupDir = deps.configBackupDir;
    this.steamCmdBlocks = deps.steamCmdBlocks;
    this.assertFilesFree = deps.assertFilesFree;
    this.backupBeforeRestart = deps.backupBeforeRestart;
    this.rcon = deps.rcon ?? (target => new BattlEyeRconClient(target));
    this.readyPollMs = options.readyPollMs ?? DEFAULT_READY_POLL_MS;
    this.readinessProbe = options.readinessProbe ?? a2sReadinessProbe;
    this.stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.platform = options.platform ?? resolveLaunchPlatform();
    this.clock = options.clock ?? Date.now;
  }

  private syncConfigBeforeStart(serverId: string): void {
    const row = this.requireServer(serverId);
    if (!this.configSync || !STARTABLE.includes(row.status)) {
      return;
    }
    try {
      this.configSync.recordExternalChange(row);
    } catch (err) {
      this.options.logger?.warn({ serverId, err }, 'serverDZ.cfg sync skipped before start');
    }
  }

  /**
   * Writes the saved RCON settings for BattlEye; without a password the file is left alone.
   * Throws when it cannot, because a server without RCON can only be force-stopped.
   */
  private writeBattlEyeConfig(server: Server): void {
    if (this.configBackupDir === undefined) {
      return;
    }
    const decrypted = decryptServerSecrets(server);
    if (!decrypted.ok) {
      throw new Error(decrypted.message);
    }
    if (decrypted.secrets.rconPassword) {
      battlEyeConfigService.syncBattlEyeConfig(server, decrypted.secrets.rconPassword, {
        backupRootDir: this.configBackupDir,
      });
    }
  }

  /** REQ-01: validates, marks `starting`, spawns the launch command and tracks the process. */
  async start(serverId: string, origin: StartOrigin = 'user'): Promise<Server> {
    this.assertFilesFree?.(serverId);
    this.syncConfigBeforeStart(serverId);
    const { server, command } = this.sqlite
      .transaction(() => {
        const current = this.requireServer(serverId);
        if (this.closing) {
          const reason = 'Aegis is shutting down.';
          throw new LifecycleError('SERVER_START_FAILED', reason, { name: current.name, reason });
        }
        if (current.status === SERVER_STATUS.RUNNING) {
          throw new LifecycleError(
            'SERVER_ALREADY_RUNNING',
            `"${current.name}" is already running.`,
            {
              name: current.name,
            },
          );
        }
        if (!STARTABLE.includes(current.status)) {
          throw this.busy(current);
        }
        this.locks.assertNoActiveEditLock(serverId);

        const mods = this.db
          .select()
          .from(serverMods)
          .where(eq(serverMods.serverId, serverId))
          .orderBy(asc(serverMods.loadOrder))
          .all();
        const workshopIds = mods.flatMap(mod =>
          mod.enabled && mod.workshopId ? [mod.workshopId] : [],
        );
        if (this.steamCmdBlocks?.(serverId, workshopIds)) {
          throw new LifecycleError(
            'SERVER_STEAMCMD_TASK_RUNNING',
            `"${current.name}" cannot start while a SteamCMD task is changing its files.`,
            { name: current.name },
          );
        }
        const folders = resolveModFolders(current.installPath, mods);
        const launch = buildLaunchCommandPreview(current, mods, this.platform, folders).command;
        if (!launch.ready) {
          // A not-ready command always carries at least one error issue (compileLaunchCommand).
          const reason = launch.issues.map(issue => issue.message).join(' ');
          throw new LifecycleError('SERVER_LAUNCH_NOT_READY', reason, {
            name: current.name,
            reason,
          });
        }
        this.saveModFolders(mods, folders.mods);
        this.transition(serverId, STARTABLE, {
          status: SERVER_STATUS.STARTING,
          autoStarted: origin === 'auto-restart' || origin === 'auto-boot',
          autoRestartDueAt: null,
          autoStartProblem: null,
          autoRestartTimes: this.restartTimesAfter(current, origin),
        });
        return { server: current, command: launch };
      })
      .immediate();

    return this.track(this.launch(serverId, server, command));
  }

  private async track<T>(work: Promise<T>): Promise<T> {
    this.inFlight.add(work);
    try {
      return await work;
    } finally {
      this.inFlight.delete(work);
    }
  }

  /** The automatic restarts that count toward the crash-loop limit once this start runs. */
  private restartTimesAfter(server: Server, origin: StartOrigin): number[] {
    if (origin === 'restart') return server.autoRestartTimes;
    if (origin !== 'auto-restart') return [];
    const now = this.clock();
    return [...server.autoRestartTimes.filter(at => now - at < AUTO_RESTART_WINDOW_MS), now];
  }

  /** Spawns the process of a server marked `starting` and stores its identity. */
  private async launch(
    serverId: string,
    server: Server,
    command: { executable: string; args: readonly string[]; cwd: string },
  ): Promise<Server> {
    let managed;
    try {
      // `server` is the row before the `starting` transition, which the sync would refuse.
      this.writeBattlEyeConfig(server);
      managed = await this.processes.spawn({
        executable: command.executable,
        args: command.args,
        cwd: command.cwd,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown spawn error.';
      const exit = error instanceof ProcessSpawnError ? error.details.exit : undefined;
      this.transition(serverId, [SERVER_STATUS.STARTING], {
        status: SERVER_STATUS.FAILED,
        ...CLEARED_RUNTIME,
        ...this.lastExit(SERVER_EXIT_REASON.START_FAILED, exit),
      });
      this.options.logger?.warn({ serverId, reason }, 'DayZ server failed to start');
      throw new LifecycleError('SERVER_START_FAILED', reason, { name: server.name, reason });
    }

    this.transition(serverId, [SERVER_STATUS.STARTING], {
      processPid: managed.identity.pid,
      processStartToken: managed.identity.startToken,
      processStartedAt: managed.startedAt,
    });
    this.watch(serverId, managed.identity, { awaitReady: true, exited: managed.exited });
    this.options.logger?.info(
      { serverId, processPid: managed.identity.pid },
      'DayZ server process started',
    );
    return this.requireServer(serverId);
  }

  /** Stores the folders found on disk. Must run inside the start transaction. */
  private saveModFolders(stored: readonly ServerMod[], resolved: readonly ServerMod[]): void {
    let changed = resolved.filter((mod, index) => mod.folderName !== stored[index]?.folderName);
    // Folder names are unique per server: a row that keeps its name (a disabled mod) keeps it.
    for (;;) {
      const moving = new Set(changed.map(mod => mod.id));
      const held = new Set(
        stored.filter(mod => !moving.has(mod.id)).map(mod => mod.folderName.toLowerCase()),
      );
      const free = changed.filter(mod => !held.has(mod.folderName.toLowerCase()));
      if (free.length === changed.length) break;
      changed = free;
    }
    const save = (id: string, folderName: string) =>
      this.db
        .update(serverMods)
        .set({ folderName, updatedAt: new Date(this.clock()) })
        .where(eq(serverMods.id, id))
        .run();
    // Cleared first, so two mods can swap names without breaking the unique index.
    for (const mod of changed) save(mod.id, '');
    for (const mod of changed) save(mod.id, mod.folderName);
  }

  /**
   * DSM-00163/00167: graceful stop. With no delay it asks DayZ to save and exit through RCON
   * #shutdown right away (replacing any pending stop). With a delay it warns players via
   * `say -1` with a countdown, keeps the server `running` and persists the stop, which runs when
   * the delay ends.
   */
  async gracefulStop(serverId: string, options: GracefulStopOptions = {}): Promise<Server> {
    const delaySec = options.delaySec ?? 0;
    return delaySec > 0
      ? this.scheduleStop(serverId, delaySec, options, false)
      : this.shutdownNow(serverId, false);
  }

  /**
   * DSM-00168: a graceful stop (now or delayed, as `gracefulStop`) that starts the server again
   * once the process has exited. Returns as soon as the stop is requested; the start runs
   * asynchronously and a failure in either phase is broadcast as `server.restart.failed`.
   */
  async restart(serverId: string, options: GracefulStopOptions = {}): Promise<Server> {
    const delaySec = options.delaySec ?? 0;
    const server = await (delaySec > 0
      ? this.scheduleStop(serverId, delaySec, options, true)
      : this.shutdownNow(serverId, true, options.scheduleId));
    // An operator's restart starts the crash-loop count over; a scheduled one does not.
    if (!options.scheduleId) {
      this.db.update(servers).set({ autoRestartTimes: [] }).where(eq(servers.id, serverId)).run();
    }
    return server;
  }

  /** DSM-00167: cancels a pending stop and tells players (best effort, not awaited). */
  async cancelPendingStop(serverId: string): Promise<Server> {
    const current = this.requireServer(serverId);
    const cleared = this.db
      .update(servers)
      .set({ ...CLEARED_PENDING_STOP, restartRequested: false, updatedAt: new Date(this.clock()) })
      .where(and(eq(servers.id, serverId), isNotNull(servers.pendingStopAt)))
      .run();
    if (cleared.changes === 0) {
      throw new LifecycleError(
        'SERVER_STOP_NOT_PENDING',
        `"${current.name}" has no pending stop.`,
        {
          name: current.name,
        },
      );
    }
    this.clearPendingStopTimer(serverId);
    this.broadcastState(serverId);
    this.options.logger?.info(
      { serverId, restart: current.restartRequested },
      'Pending stop cancelled',
    );
    void this.announce(
      current,
      cancelledWarning(current.restartRequested, current.playerMessageLanguage),
    );
    return this.requireServer(serverId);
  }

  /**
   * DSM-00163: asks DayZ to save and exit through RCON #shutdown, then returns with status
   * `stopping`. The exit is applied by the regular exit handling (`stopped`); if the process is
   * still alive after `stopTimeoutMs`, the watchdog force-kills it (`shutdown_timeout`).
   * Nothing changes when RCON cannot be reached or rejects the password.
   */
  private async shutdownNow(
    serverId: string,
    restart: boolean,
    scheduleId?: string,
  ): Promise<Server> {
    const current = this.requireServer(serverId);
    const identity = this.requireRunning(current);

    await this.withRcon(current, async session => {
      const stopping = this.transition(serverId, [SERVER_STATUS.RUNNING], {
        status: SERVER_STATUS.STOPPING,
        restartRequested: restart,
        restartScheduleId: scheduleId ?? null,
      });
      if (!stopping) {
        throw this.busy(this.requireServer(serverId));
      }
      this.armStopWatchdog(serverId, identity);

      const shutdown = await session.command(RCON_SHUTDOWN_COMMAND);
      if (!shutdown.ok) {
        // DayZ may have received it anyway; the watchdog guarantees the stop either way.
        this.options.logger?.warn(
          { serverId, error: shutdown.error },
          'RCON #shutdown was not acknowledged; waiting for the watchdog',
        );
      }
    });

    this.options.logger?.info({ serverId, restart }, 'Graceful stop requested via RCON #shutdown');
    return this.requireServer(serverId);
  }

  /**
   * DSM-00167: reserves the pending stop first (one per server, GUARD-01), then warns players.
   * If the warning cannot be delivered the reservation is rolled back and nothing changes.
   */
  private async scheduleStop(
    serverId: string,
    delaySec: number,
    { message, scheduleId }: GracefulStopOptions,
    restart: boolean,
  ): Promise<Server> {
    const current = this.requireServer(serverId);
    this.requireRunning(current);

    const requestedAt = this.clock();
    const executeAt = requestedAt + delaySec * 1000;
    const reserved = this.db
      .update(servers)
      .set({
        pendingStopAt: new Date(executeAt),
        pendingStopRequestedAt: new Date(requestedAt),
        restartRequested: restart,
        pendingStopScheduleId: scheduleId ?? null,
        updatedAt: new Date(requestedAt),
      })
      .where(
        and(
          eq(servers.id, serverId),
          eq(servers.status, SERVER_STATUS.RUNNING),
          isNull(servers.pendingStopAt),
        ),
      )
      .run();
    if (reserved.changes === 0) {
      throw this.alreadyPending(current);
    }

    // A custom message replaces this first warning only, never the countdown ones.
    const warning = `${RCON_SAY_ALL_COMMAND} ${message ?? this.countdownWarning(restart, delaySec, current)}`;
    try {
      await this.withRcon(current, async session => {
        const said = await session.command(warning);
        if (!said.ok) {
          throw new LifecycleError('SERVER_RCON_UNREACHABLE', said.message, {
            name: current.name,
            reason: said.message,
          });
        }
      });
    } catch (error) {
      const dropped = this.dropPendingStop(serverId, executeAt);
      // A scheduled run cancelled while its warning failed stays cancelled: nothing to retry.
      const cancelled = !dropped && this.requireServer(serverId).status === SERVER_STATUS.RUNNING;
      if (!scheduleId || !cancelled) {
        throw error;
      }
    }

    // Cancelled or replaced while the announcement was being sent: leave the newer timers alone.
    const latest = this.requireServer(serverId);
    if (latest.pendingStopAt?.getTime() === executeAt) {
      this.armPendingStop(latest, executeAt, requestedAt);
    }
    this.broadcastState(serverId);
    this.options.logger?.info({ serverId, delaySec, restart }, 'Delayed graceful stop scheduled');
    return this.requireServer(serverId);
  }

  /** Runs a due pending stop, unless it was cancelled or replaced in the meantime. */
  private async executePendingStop(serverId: string, executeAt: number): Promise<void> {
    this.clearPendingStopTimer(serverId);
    const server = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (server?.pendingStopAt?.getTime() !== executeAt) {
      return;
    }
    // A scheduled countdown that fires late (Aegis closed, host asleep) is dropped, not replayed.
    if (server.pendingStopScheduleId && this.clock() - executeAt > SCHEDULED_RUN_GRACE_MS) {
      this.dropPendingStop(serverId, executeAt);
      this.broadcastState(serverId);
      this.options.logger?.info(
        { serverId, scheduleId: server.pendingStopScheduleId },
        'Scheduled restart skipped: its time had already passed',
      );
      return;
    }
    // In memory only: the stored schedule id must survive an exit during the RCON login.
    this.executingStops.add(serverId);
    const restart = server.restartRequested;
    try {
      await this.shutdownNow(serverId, restart, server.pendingStopScheduleId ?? undefined);
    } catch (error) {
      this.dropPendingStop(serverId, executeAt);
      this.broadcastState(serverId);
      const errorCode = errorCodeOf(error, 'SERVER_STOP_FAILED');
      const message = error instanceof Error ? error.message : 'Unknown stop error.';
      this.options.logger?.error(
        { serverId, errorCode, reason: message, restart },
        restart ? 'Delayed restart failed to stop the server' : 'Delayed stop failed',
      );
      if (restart) {
        this.options.broadcast?.(SERVER_RESTART_FAILED_EVENT, {
          serverId,
          phase: 'stop',
          errorCode,
          message,
        });
      } else {
        this.options.broadcast?.(SERVER_STOP_FAILED_EVENT, { serverId, errorCode, message });
      }
    } finally {
      this.executingStops.delete(serverId);
    }
  }

  private async runPostStopHook(serverId: string): Promise<void> {
    if (!this.options.onServerStopped) {
      return;
    }
    try {
      await this.options.onServerStopped(serverId);
    } catch (error) {
      this.options.logger?.warn(
        { serverId, error: error instanceof Error ? error.message : String(error) },
        'Post-stop hook failed',
      );
    }
  }

  /** DSM-00168: the stop of a restart completed; start again and report a failed start. */
  private async restartAfterStop(serverId: string): Promise<void> {
    this.options.logger?.info({ serverId }, 'Restarting DayZ server after the graceful stop');
    void this.runPostStopHook(serverId);
    try {
      if (this.backupBeforeRestart && this.wantsBackup(serverId)) {
        // `stopped` with `restartRequested` means a start is owed, also after Aegis restarts. No
        // await between the stop transition and this write.
        this.db
          .update(servers)
          .set({ restartRequested: true })
          .where(eq(servers.id, serverId))
          .run();
        await this.backupBeforeRestart(serverId);
        // Aegis is closing: the next start of it completes the restart.
        if (this.closing) return;
        // An operator may have started the server before the backup took its lock.
        if (!STARTABLE.includes(this.requireServer(serverId).status)) return;
      }
      this.db
        .update(servers)
        .set({ restartRequested: false, restartScheduleId: null })
        .where(eq(servers.id, serverId))
        .run();
      await this.start(serverId, 'restart');
    } catch (error) {
      const errorCode = errorCodeOf(error, 'SERVER_START_FAILED');
      const message = error instanceof Error ? error.message : 'Unknown start error.';
      this.options.logger?.error(
        { serverId, errorCode, reason: message },
        'Restart failed to start the server',
      );
      this.options.broadcast?.(SERVER_RESTART_FAILED_EVENT, {
        serverId,
        phase: 'start',
        errorCode,
        message,
      });
    }
  }

  /** The server, while a scheduled restart is between its stop and its start. */
  owedStart(serverId: string): Server | null {
    const server = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
    return server?.status === SERVER_STATUS.STOPPED && server.restartRequested ? server : null;
  }

  /** The backup switch of the schedule that stopped the server, as it is now. */
  private wantsBackup(serverId: string): boolean {
    const scheduleId = this.requireServer(serverId).restartScheduleId;
    if (!scheduleId) return false;
    const schedule = this.db
      .select()
      .from(serverRestartSchedules)
      .where(eq(serverRestartSchedules.id, scheduleId))
      .get();
    return schedule?.backupBefore ?? false;
  }

  /** Clears the pending stop only while it is still the one scheduled for `executeAt`. */
  private dropPendingStop(serverId: string, executeAt: number): boolean {
    const result = this.db
      .update(servers)
      .set({ ...CLEARED_PENDING_STOP, restartRequested: false })
      .where(and(eq(servers.id, serverId), eq(servers.pendingStopAt, new Date(executeAt))))
      .run();
    return result.changes > 0;
  }

  /** Arms the stop and the countdown warnings whose mark lies after `from`. */
  private armPendingStop(server: Server, executeAt: number, from: number): void {
    const serverId = server.id;
    this.clearPendingStopTimer(serverId);
    const at = (time: number, run: () => void) => {
      const timer = setTimeout(run, Math.max(0, time - this.clock()));
      timer.unref();
      return timer;
    };
    const marks = [...server.playerWarningMinutes.map(minutes => minutes * 60), FINAL_WARNING_SEC];
    const warnings = marks
      .filter(mark => executeAt - mark * 1000 > from)
      .map(mark =>
        at(executeAt - mark * 1000, () => void this.sendCountdown(serverId, executeAt, mark)),
      );
    this.pendingStopTimers.set(serverId, [
      ...warnings,
      at(executeAt, () => void this.executePendingStop(serverId, executeAt)),
    ]);
  }

  private clearPendingStopTimer(serverId: string): void {
    this.pendingStopTimers.get(serverId)?.forEach(clearTimeout);
    this.pendingStopTimers.delete(serverId);
  }

  private countdownWarning(restart: boolean, leftSec: number, server: Server): string {
    const warning = restart ? defaultRestartWarning : defaultStopWarning;
    return warning(leftSec, server.playerMessageLanguage);
  }

  private async sendCountdown(serverId: string, executeAt: number, mark: number): Promise<void> {
    const pending = () => {
      const row = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
      return row?.pendingStopAt?.getTime() === executeAt ? row : undefined;
    };
    const server = pending();
    if (server) {
      const text = this.countdownWarning(server.restartRequested, mark, server);
      // Checked again after the login, so a warning never follows its cancel notice.
      await this.announce(server, text, () => pending() !== undefined);
    }
  }

  /** Best-effort in-game message; failures are only logged. */
  private async announce(
    server: Server,
    message: string,
    stillDue: () => boolean = () => true,
  ): Promise<void> {
    try {
      await this.withRcon(server, async session => {
        if (!stillDue()) {
          return;
        }
        const said = await session.command(`${RCON_SAY_ALL_COMMAND} ${message}`);
        if (!said.ok) {
          throw new Error(said.message);
        }
      });
    } catch (error) {
      this.options.logger?.warn(
        { serverId: server.id, reason: error instanceof Error ? error.message : String(error) },
        'In-game announcement failed',
      );
    }
  }

  /** The tracked process of a `running` server, or the reason it cannot be stopped. */
  private requireRunning(server: Server): ProcessIdentity {
    const identity = identityOf(server);
    if (server.status === SERVER_STATUS.STARTING || server.status === SERVER_STATUS.STOPPING) {
      throw this.busy(server);
    }
    if (server.status !== SERVER_STATUS.RUNNING || !identity) {
      throw new LifecycleError('SERVER_NOT_RUNNING', `"${server.name}" has no running process.`, {
        name: server.name,
      });
    }
    return identity;
  }

  /** Opens an RCON session for `server`, maps login failures to API errors, always closes it. */
  private async withRcon<T>(server: Server, run: (session: RconSession) => Promise<T>): Promise<T> {
    const secrets = decryptServerSecrets(server);
    if (!secrets.ok) {
      throw new LifecycleError(secrets.errorCode, secrets.message);
    }
    const password = secrets.secrets.rconPassword;
    if (!password) {
      throw new LifecycleError(
        'SERVER_RCON_NOT_CONFIGURED',
        `"${server.name}" has no BattlEye RCON password.`,
        { name: server.name },
      );
    }

    const session = this.rcon({
      host: rconConnectHost(server.rconIp),
      port: server.rconPort,
      password,
    });
    try {
      const login = await session.login();
      if (!login.ok) {
        const code =
          login.error === 'login_failed' ? 'SERVER_RCON_LOGIN_FAILED' : 'SERVER_RCON_UNREACHABLE';
        throw new LifecycleError(code, login.message, {
          name: server.name,
          reason: login.message,
        });
      }
      return await run(session);
    } finally {
      await session.close();
    }
  }

  private alreadyPending(server: Server): LifecycleError {
    return new LifecycleError(
      'SERVER_STOP_ALREADY_PENDING',
      `A stop is already scheduled for "${server.name}". Cancel it first.`,
      { name: server.name },
    );
  }

  /** REQ-04: kills the process tree without the RCON persistence flush. */
  async forceStop(serverId: string): Promise<Server> {
    const current = this.requireServer(serverId);
    const identity = identityOf(current);
    if (!identity || !ACTIVE.includes(current.status)) {
      throw new LifecycleError('SERVER_NOT_RUNNING', `"${current.name}" has no running process.`, {
        name: current.name,
      });
    }

    const previous = current.status;
    this.unwatch(serverId);
    this.transition(serverId, [previous], { status: SERVER_STATUS.STOPPING });
    try {
      await this.processes.killTree(identity);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown kill error.';
      this.transition(serverId, [SERVER_STATUS.STOPPING], { status: previous });
      this.watch(serverId, identity, { awaitReady: previous === SERVER_STATUS.STARTING });
      this.options.logger?.error({ serverId, reason }, 'Force-stop failed');
      throw new LifecycleError('SERVER_STOP_FAILED', reason, { name: current.name, reason });
    }

    this.transition(serverId, [SERVER_STATUS.STOPPING], {
      status: SERVER_STATUS.STOPPED,
      ...CLEARED_RUNTIME,
      ...this.lastExit(SERVER_EXIT_REASON.FORCE_STOPPED),
    });
    this.options.logger?.info({ serverId }, 'DayZ server force-stopped');
    void this.runPostStopHook(serverId);
    return this.requireServer(serverId);
  }

  /** REQ-05: aligns stored state with the OS after DSM (re)starts; adopts surviving processes. */
  async reconcile(): Promise<ReconcileResult> {
    const handled = new Set<string>();
    const unchecked = new Set<string>();
    for (const server of this.db.select().from(servers).all()) {
      try {
        await this.reconcileServer(server, handled);
      } catch (error) {
        unchecked.add(server.id);
        this.options.logger?.error(
          { serverId: server.id, err: error },
          'Failed to reconcile a server process',
        );
      }
    }
    return { handled, unchecked };
  }

  private async reconcileServer(server: Server, handled: Set<string>): Promise<void> {
    const identity = identityOf(server);
    if (!identity) {
      // Aegis ended between the stop of a scheduled restart and its start.
      if (server.status === SERVER_STATUS.STOPPED && server.restartRequested) {
        this.db
          .update(servers)
          .set({ restartScheduleId: null })
          .where(eq(servers.id, server.id))
          .run();
        handled.add(server.id);
        void this.restartAfterStop(server.id);
      } else if (ACTIVE.includes(server.status)) {
        this.transition(server.id, [server.status], { status: SERVER_STATUS.STOPPED });
      }
      return;
    }

    if (await this.isAliveSafe(server.id, identity)) {
      this.readopt(server, identity);
    } else {
      await this.recordOfflineExit(server, handled);
    }
  }

  /**
   * A tracked process ended while DSM was down: a stop that was in progress completed (and a
   * requested restart starts the server again, DSM-00168); anything else is an unexpected exit.
   */
  private async recordOfflineExit(server: Server, handled: Set<string>): Promise<void> {
    const wasStopping = server.status === SERVER_STATUS.STOPPING;
    const wasRunning = server.status === SERVER_STATUS.RUNNING;
    const wasStarting = server.status === SERVER_STATUS.STARTING;
    const clean = (wasRunning || wasStarting) && (await hasCleanShutdown(server));
    const unexpectedReason =
      wasRunning && clean
        ? SERVER_EXIT_REASON.STOPPED_OUTSIDE
        : SERVER_EXIT_REASON.EXITED_WHILE_OFFLINE;
    const exited = this.transition(server.id, [server.status], {
      status: wasStopping ? SERVER_STATUS.STOPPED : SERVER_STATUS.FAILED,
      ...CLEARED_RUNTIME,
      ...this.lastExit(wasStopping ? SERVER_EXIT_REASON.STOPPED : unexpectedReason),
    });
    if (!exited) return;
    if (wasStopping && server.restartRequested) {
      handled.add(server.id);
      void this.restartAfterStop(server.id);
    } else if (wasStopping) {
      void this.runPostStopHook(server.id);
    } else if (
      !clean &&
      !this.stopPending(server) &&
      (wasRunning || (wasStarting && server.autoStarted))
    ) {
      this.reportUnexpectedExit(server.id);
    }
  }

  /** A delayed stop, not a restart, was waiting: the operator wants the server down. */
  private stopPending(server: Server): boolean {
    return server.pendingStopAt !== null && !server.restartRequested;
  }

  private reportUnexpectedExit(serverId: string): void {
    try {
      this.options.onUnexpectedExit?.(serverId);
    } catch (error) {
      this.options.logger?.error({ serverId, err: error }, 'Crash handling failed');
    }
  }

  /** Tracks a process that survived a DSM restart and resumes its pending stop (DSM-00167). */
  private readopt(server: Server, identity: ProcessIdentity): void {
    // A server that was still starting when DSM went down keeps waiting until it is ready, and
    // one that was stopping keeps stopping (DSM-00352).
    const stillStarting = server.status === SERVER_STATUS.STARTING;
    const stillStopping = server.status === SERVER_STATUS.STOPPING;
    if (!stillStarting && !stillStopping) {
      this.transition(server.id, [server.status], { status: SERVER_STATUS.RUNNING });
    }
    this.watch(server.id, identity, { awaitReady: stillStarting });
    if (stillStopping) {
      this.armStopWatchdog(server.id, identity);
      // DSM may have gone down before #shutdown was sent; DayZ must get its chance to save.
      void this.resendShutdown(server, identity);
    }
    this.options.logger?.info(
      { serverId: server.id, processPid: identity.pid },
      'Re-adopted DayZ server',
    );
    if (server.pendingStopAt) {
      // Runs right away when the stop came due while DSM was down (REQ-08).
      // Only the warnings still ahead; those that came due while DSM was down are dropped.
      this.armPendingStop(server, server.pendingStopAt.getTime(), this.clock());
      this.options.logger?.info(
        { serverId: server.id, executeAt: server.pendingStopAt.toISOString() },
        'Resumed pending stop',
      );
    }
  }

  /** Best effort and never awaited: the re-armed watchdog ends the stop either way. */
  private async resendShutdown(server: Server, identity: ProcessIdentity): Promise<void> {
    try {
      await this.withRcon(server, async session => {
        // The process may have exited, and a new one started, during the login.
        if (!this.isWatching(server.id, identity)) {
          return;
        }
        const shutdown = await session.command(RCON_SHUTDOWN_COMMAND);
        if (!shutdown.ok) {
          throw new Error(shutdown.message);
        }
      });
    } catch (error) {
      this.options.logger?.warn(
        { serverId: server.id, reason: error instanceof Error ? error.message : String(error) },
        'RCON #shutdown could not be re-sent; waiting for the watchdog',
      );
    }
  }

  /** Aegis is shutting down: called before running backups are aborted. */
  beginClose(): void {
    this.closing = true;
  }

  get isClosing(): boolean {
    return this.closing;
  }

  /** Records on the server why Aegis will not start it by itself, and drops a waiting restart. */
  setAutoStartProblem(serverId: string, problem: ServerAutoStartProblemDto): void {
    this.db
      .update(servers)
      .set({
        autoStartProblem: problem,
        autoRestartDueAt: null,
        updatedAt: new Date(this.clock()),
      })
      .where(eq(servers.id, serverId))
      .run();
    this.broadcastState(serverId);
  }

  /**
   * Stops timers only; tracked game servers keep running (DSM-00160 D1) and pending stops stay
   * stored, to be resumed by the next `reconcile` (DSM-00167).
   */
  async close(): Promise<void> {
    this.closing = true;
    // Without this, a stop during a start could leave a live DayZ with no stored pid. Nothing
    // is awaited when no start is in flight, so the timers then stop at once.
    if (this.inFlight.size > 0) await Promise.allSettled(this.inFlight);
    for (const serverId of [...this.watched.keys()]) {
      this.unwatch(serverId);
    }
    for (const serverId of [...this.pendingStopTimers.keys()]) {
      this.clearPendingStopTimer(serverId);
    }
  }

  /** Number of tracked processes (diagnostics and tests). */
  get watchedCount(): number {
    return this.watched.size;
  }

  private watch(
    serverId: string,
    identity: ProcessIdentity,
    options: { awaitReady: boolean; exited?: Promise<ProcessExit> },
  ): void {
    this.unwatch(serverId);
    this.watched.set(serverId, { identity, readyTimer: null, stopTimer: null });
    if (options.awaitReady) {
      this.scheduleReadinessCheck(serverId, identity);
    }

    void options.exited?.then(exit => this.handleExit(serverId, identity, exit));

    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.pollOnce();
      }, this.pollIntervalMs);
      this.pollTimer.unref();
    }
  }

  private unwatch(serverId: string): void {
    const entry = this.watched.get(serverId);
    if (entry?.readyTimer) {
      clearTimeout(entry.readyTimer);
    }
    if (entry?.stopTimer) {
      clearTimeout(entry.stopTimer);
    }
    this.watched.delete(serverId);
    if (this.watched.size === 0 && this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private isWatching(serverId: string, identity: ProcessIdentity): boolean {
    const entry = this.watched.get(serverId);
    return entry !== undefined && sameIdentity(entry.identity, identity);
  }

  /** Starts the graceful-stop watchdog on the tracked process (tracking it first if needed). */
  private armStopWatchdog(serverId: string, identity: ProcessIdentity): void {
    if (!this.isWatching(serverId, identity)) {
      this.watch(serverId, identity, { awaitReady: false });
    }
    const entry = this.watched.get(serverId) as WatchEntry;
    entry.stopTimer = setTimeout(() => {
      void this.onStopTimeout(serverId, identity);
    }, this.stopTimeoutMs);
    entry.stopTimer.unref();
  }

  /**
   * The process ignored #shutdown for `stopTimeoutMs`: force-kill it and record why. No staleness
   * check is needed because an exit (or a force-stop) unwatches and clears this timer first.
   */
  private async onStopTimeout(serverId: string, identity: ProcessIdentity): Promise<void> {
    this.unwatch(serverId);
    try {
      await this.processes.killTree(identity);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown kill error.';
      this.options.logger?.error({ serverId, reason }, 'Watchdog kill after #shutdown failed');
      // Keep tracking so a later exit is still detected; the admin can force-stop.
      this.watch(serverId, identity, { awaitReady: false });
      return;
    }
    const restart = this.requireServer(serverId).restartRequested;
    const stopped = this.transition(serverId, [SERVER_STATUS.STOPPING], {
      status: SERVER_STATUS.STOPPED,
      ...CLEARED_RUNTIME,
      ...this.lastExit(SERVER_EXIT_REASON.SHUTDOWN_TIMEOUT),
    });
    this.options.logger?.warn(
      { serverId, stopTimeoutMs: this.stopTimeoutMs },
      'DayZ did not exit after #shutdown; force-killed by the watchdog',
    );
    if (stopped && restart) {
      void this.restartAfterStop(serverId);
    } else if (stopped) {
      void this.runPostStopHook(serverId);
    }
  }

  /**
   * DSM-00191/00365: `starting` → `running` once the server answers on its query port and its
   * mission has finished loading. There is no deadline: a slow start stays `starting`, and an
   * exit is caught by the liveness poll.
   */
  private scheduleReadinessCheck(serverId: string, identity: ProcessIdentity): void {
    const entry = this.watched.get(serverId);
    if (!entry || !sameIdentity(entry.identity, identity)) {
      return;
    }
    // A re-armed watch must not leave a second loop behind.
    clearTimeout(entry.readyTimer ?? undefined);
    entry.readyTimer = setTimeout(() => {
      void this.checkReady(serverId, identity);
    }, this.readyPollMs);
    entry.readyTimer.unref();
  }

  private async checkReady(serverId: string, identity: ProcessIdentity): Promise<void> {
    const server = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server || server.status !== SERVER_STATUS.STARTING) {
      return;
    }
    let ready = await this.readinessProbe(server.queryPort).catch(() => false);
    const entry = this.watched.get(serverId);
    // The probe took time: a stop, an exit or a new start may have replaced this process.
    if (!entry || !sameIdentity(entry.identity, identity)) {
      return;
    }
    if (ready) {
      entry.initFinished ??= createInitSequenceCheck(server, error =>
        this.options.logger?.warn(
          { serverId, error: error instanceof Error ? error.message : String(error) },
          'Server log could not be read; the server stays starting',
        ),
      );
      ready = await entry.initFinished();
      // So did the log read.
      if (!this.isWatching(serverId, identity)) {
        return;
      }
    }
    if (ready) {
      // An answer on the port is not proof that it is still our process (a reused PID).
      if (await this.isAliveSafe(serverId, identity)) {
        this.transition(serverId, [SERVER_STATUS.STARTING], { status: SERVER_STATUS.RUNNING });
      } else {
        await this.handleExit(serverId, identity, null);
      }
    } else {
      this.scheduleReadinessCheck(serverId, identity);
    }
  }

  /** Detects exits of tracked processes, including re-adopted ones without an exit event. */
  private async pollOnce(): Promise<void> {
    if (this.polling) {
      return;
    }
    this.polling = true;
    try {
      for (const [serverId, entry] of [...this.watched]) {
        if (!this.processes.isPidRunning(entry.identity.pid)) {
          await this.handleExit(serverId, entry.identity, null);
        }
      }
    } finally {
      this.polling = false;
    }
  }

  /** REQ-02/03: applies an exit only while it still describes the tracked process (GUARD-03). */
  private handleExit(
    serverId: string,
    identity: ProcessIdentity,
    exit: ProcessExit | null,
  ): Promise<void> {
    return this.track(this.applyExit(serverId, identity, exit));
  }

  private async applyExit(
    serverId: string,
    identity: ProcessIdentity,
    exit: ProcessExit | null,
  ): Promise<void> {
    if (!this.isWatching(serverId, identity)) {
      return;
    }
    this.unwatch(serverId);

    const tracked = () => {
      const row = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
      const stored = row && identityOf(row);
      return stored && sameIdentity(stored, identity) ? row : undefined;
    };
    // The row as the exit found it: a stop that fails during the log read must not change it.
    const server = tracked();
    if (!server) {
      return;
    }
    let clean = false;
    if (server.status === SERVER_STATUS.RUNNING) {
      clean = await hasCleanShutdown(server);
      // A force-stop or a new start during the read wins.
      if (!tracked()) {
        return;
      }
    }

    const outcome: Record<ServerStatus, [ServerStatus, ServerExitReason]> = {
      [SERVER_STATUS.STARTING]: [SERVER_STATUS.FAILED, SERVER_EXIT_REASON.START_FAILED],
      [SERVER_STATUS.RUNNING]: [SERVER_STATUS.FAILED, SERVER_EXIT_REASON.CRASHED],
      [SERVER_STATUS.STOPPING]: [SERVER_STATUS.STOPPED, SERVER_EXIT_REASON.STOPPED],
      [SERVER_STATUS.STOPPED]: [SERVER_STATUS.STOPPED, SERVER_EXIT_REASON.STOPPED],
      [SERVER_STATUS.FAILED]: [SERVER_STATUS.FAILED, SERVER_EXIT_REASON.CRASHED],
    };
    const [status, reason] = clean
      ? [SERVER_STATUS.FAILED, SERVER_EXIT_REASON.STOPPED_OUTSIDE]
      : outcome[server.status];
    const exited = this.transition(serverId, [server.status], {
      status,
      ...CLEARED_RUNTIME,
      ...this.lastExit(reason, exit ?? undefined),
    });
    this.options.logger?.warn(
      { serverId, reason, exitCode: exit?.code ?? null, signal: exit?.signal ?? null },
      'DayZ server process exited',
    );
    // DSM-00168: the graceful stop of a restart completed.
    if (exited && server.status === SERVER_STATUS.STOPPING && server.restartRequested) {
      void this.restartAfterStop(serverId);
    } else if (exited && status === SERVER_STATUS.STOPPED) {
      void this.runPostStopHook(serverId);
    } else if (
      exited &&
      ((reason === SERVER_EXIT_REASON.CRASHED && !this.stopPending(server)) ||
        (reason === SERVER_EXIT_REASON.START_FAILED && server.autoStarted))
    ) {
      this.reportUnexpectedExit(serverId);
    }
  }

  private async isAliveSafe(serverId: string, identity: ProcessIdentity): Promise<boolean> {
    try {
      return await this.processes.isAlive(identity);
    } catch (error) {
      // Identity lookup failed (e.g. PowerShell unavailable): fall back to the PID check.
      this.options.logger?.warn(
        { serverId, error: error instanceof Error ? error.message : String(error) },
        'Process identity check failed; using PID liveness',
      );
      return this.processes.isPidRunning(identity.pid);
    }
  }

  /**
   * Conditional status/field update (GUARD-01); broadcasts when the status changed. Leaving
   * `running` also drops a pending stop (DSM-00167 REQ-07).
   */
  private transition(
    serverId: string,
    from: readonly ServerStatus[],
    set: Partial<NewServer>,
  ): boolean {
    const leavesRunning = set.status !== undefined && set.status !== SERVER_STATUS.RUNNING;
    // A restart lives through `stopping` only; any other new status ends it (DSM-00168 REQ-06).
    const endsRestart = leavesRunning && set.status !== SERVER_STATUS.STOPPING;
    const before = leavesRunning
      ? this.db.select().from(servers).where(eq(servers.id, serverId)).get()
      : undefined;
    const result = this.db
      .update(servers)
      .set({
        ...set,
        ...(leavesRunning ? CLEARED_PENDING_STOP : {}),
        ...(endsRestart ? { restartRequested: false } : {}),
        updatedAt: new Date(this.clock()),
      })
      .where(and(eq(servers.id, serverId), inArray(servers.status, [...from])))
      .run();
    const changed = result.changes > 0;
    if (changed && leavesRunning) {
      this.clearPendingStopTimer(serverId);
      this.releaseInterruptedRun(before);
    }
    if (changed && set.status) {
      this.broadcastState(serverId);
    }
    return changed;
  }

  /**
   * A scheduled countdown ended early by a stop or crash, not by a cancel, gives its run back.
   * Marked up to now rather than cleared, so no past run is looked at again.
   */
  private releaseInterruptedRun(before: Server | undefined): void {
    const now = this.clock();
    // Running at its own time is not an interruption, even if its timer fired a little early.
    if (!before?.pendingStopScheduleId || this.executingStops.has(before.id)) {
      return;
    }
    if ((before.pendingStopAt?.getTime() ?? 0) > now) {
      this.db
        .update(serverRestartSchedules)
        .set({ lastHandledAt: new Date(now) })
        .where(eq(serverRestartSchedules.id, before.pendingStopScheduleId))
        .run();
    }
  }

  /** `server.status.changed` with the current status, last exit and pending stop. */
  private broadcastState(serverId: string): void {
    if (!this.options.broadcast) {
      return;
    }
    const server = this.requireServer(serverId);
    this.options.broadcast(SERVER_STATUS_CHANGED_EVENT, {
      serverId,
      status: server.status,
      lastExit: toServerLastExit(server),
      pendingStop: toServerPendingStop(server),
      restartRequested: server.restartRequested,
      autoStartProblem: server.autoStartProblem,
    });
  }

  private lastExit(reason: ServerExitReason, exit?: ProcessExit): Partial<NewServer> {
    return {
      lastExitReason: reason,
      lastExitCode: exit?.code ?? null,
      lastExitSignal: exit?.signal ?? null,
      lastExitAt: new Date(this.clock()),
    };
  }

  private requireServer(serverId: string): Server {
    const server = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server) {
      throw new LifecycleError('SERVER_NOT_FOUND', `Server with ID '${serverId}' not found`, {
        id: serverId,
      });
    }
    return server;
  }

  private busy(server: Server): LifecycleError {
    return new LifecycleError(
      'SERVER_TRANSITION_IN_PROGRESS',
      `"${server.name}" is ${server.status}.`,
      { name: server.name, status: server.status },
    );
  }
}
