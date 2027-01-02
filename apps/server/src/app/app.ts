import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';

import {
  isServerActiveStatus,
  SERVER_STATUS,
  SERVER_STATUS_CHANGED_EVENT,
  type UserRole,
} from '@aegis/api-contracts';
import { configureVaultKeyDir, type DatabaseInstance, initDatabase } from '@aegis/database';
import { createProcessManager, type ProcessManager } from '@aegis/platform';

import { dataPaths } from '../config/data-dir';
import { type EnvConfig } from '../config/env';
import { listenWarning } from '../config/network';
import { resolveSessionSecret } from '../config/session-secret';
import { resolveWebDir } from '../config/web-dir';
import { modules as builtModules } from '../modules.generated';
import { registerAuditRoutes } from '../routes/audit';
import { registerAuthRoutes } from '../routes/auth';
import { registerHealthRoutes } from '../routes/health';
import { registerLaunchCommandRoutes } from '../routes/launch-command';
import { registerOperatorsRoutes } from '../routes/operators';
import { registerProfileRoutes } from '../routes/profile';
import { registerRealtimeRoutes } from '../routes/realtime';
import { registerServerBackupRoutes } from '../routes/server-backups';
import { registerServerConfigRoutes } from '../routes/server-config';
import { registerServerLifecycleRoutes } from '../routes/server-lifecycle';
import { registerServerLogRetentionRoutes } from '../routes/server-log-retention';
import { registerServerLogRoutes } from '../routes/server-logs';
import { registerServerModsRoutes } from '../routes/server-mods';
import { registerServerModulesRoutes } from '../routes/server-modules';
import { registerServerPlayersRoutes } from '../routes/server-players';
import { registerServerQueryRoutes } from '../routes/server-query';
import { registerServerRestartSchedulesRoutes } from '../routes/server-restart-schedules';
import { registerServerTelemetryRoutes } from '../routes/server-telemetry';
import { registerServerUpdateRoutes } from '../routes/server-updates';
import { registerServersRoutes } from '../routes/servers';
import { registerSessionsRoutes } from '../routes/sessions';
import { registerSetupRoutes } from '../routes/setup';
import { registerSteamRoutes } from '../routes/steam';
import { registerTaskRoutes } from '../routes/tasks';
import { registerWorkshopRoutes } from '../routes/workshop';
import { AuditLog } from '../services/audit/audit-log.service';
import { ServerBackupService } from '../services/backups/server-backup.service';
import { LoginAttemptGuard } from '../services/identity/attempt-guard';
import { findLiveSession, touchSession } from '../services/identity/sessions';
import { clientAddress } from '../services/identity/sign-in';
import { ServerLogCleanupService } from '../services/logs/server-log-cleanup';
import { ServerLogCleanupScheduler } from '../services/logs/server-log-cleanup-scheduler';
import { ModuleStateService } from '../services/modules/module-state.service';
import type { PlayerRconFactory } from '../services/players/player-list.service';
import { queryA2sInfo } from '../services/query/a2s-info.client';
import { type A2sQueryFn, ServerQueryService } from '../services/query/server-query.service';
import { sseHub } from '../services/realtime/sse-hub';
import { SseTicketStore } from '../services/realtime/sse-ticket-store';
import { ConfigEditLockService } from '../services/server/config-edit-lock.service';
import { ModService } from '../services/server/mod.service';
import { ServerService } from '../services/server/server.service';
import { ServerDzConfigService } from '../services/server/server-dz-config.service';
import {
  a2sReadinessProbe,
  type RconSessionFactory,
  type ReadinessProbe,
  ServerLifecycleService,
} from '../services/server/server-lifecycle.service';
import { ServiceError } from '../services/service-error';
import { ModReplaceService } from '../services/steam/mod-replace.service';
import { ModSyncService } from '../services/steam/mod-sync.service';
import { ServerUpdateService } from '../services/steam/server-update.service';
import { SteamHealthService } from '../services/steam/steam-health.service';
import { SteamSettingsService } from '../services/steam/steam-settings.service';
import { steamWorkshopService } from '../services/steam/steam-workshop.service';
import { endSteamCmdProcesses, setSteamCmdStartLogger } from '../services/steam/steamcmd-signin';
import { BackgroundTaskRegistry, LOCK_ERRORS } from '../services/tasks/task-registry.service';
import { ServerTelemetryService } from '../services/telemetry/server-telemetry.service';
import { sendApiError, sendServiceFailure } from '../utils/api-error';
import { serializeRequest } from '../utils/log-redaction';

import { registerAudit } from './audit';
import { registerAutoStart } from './auto-start';
import { registerLogMonitor } from './log-monitor';
import { registerModuleRoutes } from './module-routes';
import { registerPlayerServices } from './player-services';
import { registerRestartScheduling } from './restart-scheduling';
import { enforceAccountState, enforceRoleGate } from './role-guards';
import { registerSecurityHeaders } from './security-headers';
import { isAppRoute, registerWebApp } from './web-app';

export interface BuildAppOptions {
  config: EnvConfig;
  serverOptions?: FastifyServerOptions;
  db?: DatabaseInstance;
  /** OS process adapter; defaults to the platform implementation (DSM-00160). */
  processManager?: ProcessManager;
  /** RCON client factory for the graceful stop; defaults to the BattlEye client (DSM-00163). */
  rconSessionFactory?: RconSessionFactory;
  /** RCON client factory for the player list's held session (DSM-00194). */
  playerRconFactory?: PlayerRconFactory;
  /** Skip reconciling stored server processes on startup (tests that seed state later). */
  skipLifecycleReconcile?: boolean;
  /** Readiness check for a starting server; tests inject one instead of opening UDP sockets. */
  readinessProbe?: ReadinessProbe;
  /** A2S query client; tests inject a fake instead of opening UDP sockets (DSM-00190). */
  a2sQuery?: A2sQueryFn;
  /** Failed sign-in counters; tests inject one with a fake clock. */
  loginGuard?: LoginAttemptGuard;
  /** Log destination (tests assert on log output); defaults to stdout. */
  logStream?: { write: (line: string) => void };
  /** Modules served by this app; tests add a fake one. Defaults to the build list. */
  modules?: typeof builtModules;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: {
      level: options.config.LOG_LEVEL,
      // DSM-00348: credentials in query strings (SSE tickets) never reach the request log.
      serializers: { req: serializeRequest },
      ...(options.logStream ? { stream: options.logStream } : {}),
    },
    trustProxy: options.config.TRUST_PROXY,
    ...options.serverOptions,
  });

  const modules = options.modules ?? builtModules;
  app.log.debug({ modules: modules.map(m => m.manifest.id) }, 'Modules in this build');

  const paths = dataPaths(options.config.DSM_DATA_DIR);
  // Before anything is written: a refused start creates nothing.
  const webDir = resolveWebDir(options.config, paths.dataDir);
  configureVaultKeyDir(paths.dataDir);
  const dbInstance =
    options.db ??
    initDatabase({
      dbPath: paths.database,
      vaultKeyDir: paths.dataDir,
      backupDir: paths.databaseBackups,
    });
  if (dbInstance.backup) {
    // Not the logger: a rollback needs this path, whatever LOG_LEVEL is.
    process.stdout.write(`Database copied before the upgrade: ${dbInstance.backup.path}\n`);
    for (const warning of dbInstance.backup.warnings) app.log.warn(warning);
  }
  app.decorate('dataPaths', paths);
  const logCleanup = new ServerLogCleanupService(dbInstance.db, paths.logArchives);
  const logCleanupScheduler = new ServerLogCleanupScheduler({
    db: dbInstance.db,
    cleanup: logCleanup,
    logger: app.log,
  });
  app.decorate('logCleanup', logCleanup);
  app.decorate('db', dbInstance.db);
  app.decorate('sqlite', dbInstance.sqlite);
  app.decorate('closeDb', () => dbInstance.close());
  app.decorate(
    'auditLog',
    new AuditLog({ db: dbInstance.db, sqlite: dbInstance.sqlite, logger: app.log }),
  );
  registerAudit(app);
  app.decorate('sseHub', sseHub);
  sseHub.setSessionCheck(
    sid => findLiveSession(dbInstance.db, sid) !== undefined,
    (error, sid) => app.log.error({ err: error, sid }, 'Session check failed; streams closed'),
  );
  app.decorate('sseTickets', new SseTicketStore());
  // A separate store, so an SSE ticket opens no download and the other way round.
  app.decorate('downloadTickets', new SseTicketStore());
  app.decorate('loginGuard', options.loginGuard ?? new LoginAttemptGuard());

  const taskRegistry = new BackgroundTaskRegistry(sseHub);
  app.decorate('taskRegistry', taskRegistry);
  const locks = new ConfigEditLockService(dbInstance.db, dbInstance.sqlite);
  const serverDzConfig = new ServerDzConfigService({
    db: dbInstance.db,
    sqlite: dbInstance.sqlite,
    locks,
    backupRootDir: paths.configBackups,
    steamCmdBlocks: serverId => taskRegistry.isServerBlockedBySteamCmd(serverId, []),
  });
  app.decorate('serverDzConfig', serverDzConfig);
  const serverBackups = new ServerBackupService({
    db: dbInstance.db,
    taskRegistry,
    backupRootDir: paths.serverBackups,
    a2sQuery: options.a2sQuery ?? queryA2sInfo,
    configSync: serverDzConfig,
    audit: app.auditLog,
    logger: app.log,
  });
  app.decorate('serverBackups', serverBackups);
  app.addHook('onReady', async () => {
    await serverBackups.removeLeftovers();
    await serverBackups.recoverSwaps();
  });
  const sessionChecked = new WeakSet<FastifyRequest>();
  // onRequest runs before the body arrives. A held-back body must not outlive a revoke or disable.
  app.addHook('preHandler', async (request, reply) => {
    if (!sessionChecked.has(request)) return;
    if (!app.isSessionActive(request.user.sid)) {
      return sendApiError(reply, 401, 'AUTH_SESSION_INVALID', 'Session is invalid or expired');
    }
    return enforceAccountState(app.db, request, reply);
  });

  // A backup, restore or wipe holds these files, and an unfinished file change blocks them: every
  // write to the server waits, whichever route asks for it. These POSTs change no server file.
  // The same holds while a scheduled restart owes a start, and then for the edit lock too: whatever
  // gets in first would make that start refuse, and the server would stay down.
  const editLockRoute = '/api/v1/servers/:id/config/server-dz/lock';
  const openDuringBackup = new Set(
    [
      'backups/delete',
      'backups/retention',
      'backups/:backupId/download-ticket',
      'restart-schedules/:scheduleId',
      'validate-paths',
      'logs/cleanup/preview',
      'config/server-dz/sync',
      'config/server-dz/validate',
      'config/server-dz/lock',
      'config/server-dz/lock/heartbeat',
      'config/server-dz/lock/release',
      'modules/:moduleId',
    ].map(route => `/api/v1/servers/:id/${route}`),
  );
  app.addHook('preHandler', async (request, reply) => {
    if (
      request.method === 'GET' ||
      request.method === 'HEAD' ||
      request.method === 'OPTIONS' ||
      !request.routeOptions.url?.startsWith('/api/v1/servers/:id')
    ) {
      return;
    }
    const { id } = request.params as { id: string };
    const owed = app.lifecycle.owedStart(id);
    const open = openDuringBackup.has(request.routeOptions.url);
    if (open && !(owed && request.routeOptions.url === editLockRoute)) return;
    const block = owed
      ? new ServiceError(
          409,
          LOCK_ERRORS.server_backup.code,
          `"${owed.name}" cannot be changed while it is being backed up.`,
          { params: { name: owed.name } },
        )
      : serverBackups.blocker(id);
    if (block) return sendServiceFailure(reply, block);
  });
  const steamHealth = new SteamHealthService(dbInstance.db);
  app.decorate('steamHealth', steamHealth);
  const modSync = new ModSyncService({
    db: dbInstance.db,
    steamHealth,
    taskRegistry,
    logger: app.log,
    workshop: steamWorkshopService,
  });
  app.decorate('modSync', modSync);
  setSteamCmdStartLogger(reason => app.log.warn({ reason }, 'SteamCMD could not be started'));
  app.decorate(
    'modReplace',
    new ModReplaceService({ db: dbInstance.db, taskRegistry, modSync, logger: app.log }),
  );
  app.decorate(
    'serverUpdate',
    new ServerUpdateService({
      db: dbInstance.db,
      steamHealth,
      taskRegistry,
      backupRootDir: paths.configBackups,
    }),
  );
  app.decorate(
    'steamSettingsService',
    new SteamSettingsService({
      db: dbInstance.db,
      hub: sseHub,
      health: steamHealth,
      taskRegistry,
      steamCmdDir: paths.steamCmd,
    }),
  );
  const moduleState = new ModuleStateService(
    dbInstance.db,
    modules.map(m => m.manifest),
  );
  app.decorate('moduleState', moduleState);
  app.decorate('serverQuery', new ServerQueryService({ query: options.a2sQuery }));
  app.decorate(
    'modService',
    new ModService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      isWorkshopIdInUse: workshopId => taskRegistry.isWorkshopIdInUse(workshopId),
    }),
  );
  app.decorate(
    'serverService',
    new ServerService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      backupRootDir: paths.configBackups,
    }),
  );

  registerPlayerServices(app, dbInstance, {
    backupRootDir: paths.configBackups,
    rcon: options.playerRconFactory,
  });

  // Under the service, a DayZ process must not be a child of Aegis, or a stop would end it.
  const processManager =
    options.processManager ??
    createProcessManager(process.platform, undefined, {
      outliveParent: process.env.AEGIS_SERVICE === '1',
    });
  const lifecycle = new ServerLifecycleService(
    {
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      processes: processManager,
      locks,
      configSync: serverDzConfig,
      configBackupDir: paths.configBackups,
      steamCmdBlocks: (serverId, workshopIds) =>
        taskRegistry.isServerBlockedBySteamCmd(serverId, workshopIds),
      rcon: options.rconSessionFactory,
      assertFilesFree: serverId => {
        const block = serverBackups.blocker(serverId);
        if (block) throw block;
      },
      backupBeforeRestart: serverId => serverBackups.backupBeforeRestart(serverId),
    },
    {
      readyPollMs: options.config.DSM_SERVER_READY_POLL_MS,
      readinessProbe: options.readinessProbe,
      stopTimeoutMs: options.config.DSM_SERVER_STOP_TIMEOUT_MS,
      pollIntervalMs: options.config.DSM_SERVER_POLL_INTERVAL_MS,
      logger: app.log,
      broadcast: (event, data) => {
        // The held RCON session belongs to a running server only.
        if (
          event === SERVER_STATUS_CHANGED_EVENT &&
          'status' in data &&
          data.status !== SERVER_STATUS.RUNNING
        ) {
          app.playerList.release(data.serverId);
        }
        sseHub.broadcast(event, data);
      },
      onServerStopped: serverId => logCleanupScheduler.handleServerStopped(serverId),
      onUnexpectedExit: serverId => autoStart.handleCrash(serverId),
    },
  );
  app.decorate('lifecycle', lifecycle);
  const autoStart = registerAutoStart(
    app,
    dbInstance,
    lifecycle,
    options.readinessProbe ?? a2sReadinessProbe,
  );

  registerRestartScheduling(app, dbInstance, lifecycle);

  const telemetry = new ServerTelemetryService({
    readUsage: pid => processManager.readUsage(pid),
    listServers: () =>
      app.serverService.list().map(server => ({
        id: server.id,
        pid: isServerActiveStatus(server.status) ? server.processPid : null,
        installPath: server.installPath,
      })),
    broadcast: (event, data) => sseHub.broadcast(event, data),
    logger: app.log,
  });
  app.decorate('telemetry', telemetry);
  app.addHook('onReady', async () => {
    telemetry.start();
    logCleanupScheduler.start();
    try {
      await steamHealth.refresh();
    } catch (error) {
      app.log.error(error, 'Failed to check SteamCMD health on startup');
    }
  });
  app.addHook('onClose', async () => {
    logCleanupScheduler.close();
    telemetry.close();
  });
  registerLogMonitor(app);
  if (!options.skipLifecycleReconcile) {
    // A failed reconciliation must not keep DSM from booting (health then reports the cause).
    app.addHook('onReady', async () => {
      try {
        // Returns without waiting for the starts, so listening is not delayed.
        autoStart.boot(await lifecycle.reconcile());
      } catch (error) {
        app.log.error(error, 'Failed to reconcile server processes on startup');
      }
    });
  }
  // Before the server waits for open responses.
  app.addHook('preClose', async () => sseHub.closeAll());
  // Before `onClose` aborts a running backup, so the restart waiting for it leaves its start owed.
  app.addHook('preClose', async () => lifecycle.beginClose());
  // Not `onClose`: that waits for open requests, and one of them may be waiting for SteamCMD.
  app.addHook('preClose', async () => {
    // First, so a running task ends as cancelled, not failed.
    taskRegistry.close();
    await endSteamCmdProcesses();
  });
  // Only timers stop; DayZ processes keep running across DSM restarts (DSM-00160 D1).
  app.addHook('onClose', async () => {
    sseHub.setSessionCheck(null);
    await lifecycle.close();
  });

  app.addHook('onListen', async () => {
    const warning = listenWarning(options.config.HOST);
    if (warning) {
      app.log.warn(warning);
    }
  });

  registerSecurityHeaders(app, webDir);
  if (webDir) registerWebApp(app, webDir);
  // Allow empty bodies when Content-Type: application/json is sent on DELETE/GET requests
  const defaultJsonParser = app.getDefaultJsonParser('error', 'error');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    if (typeof body === 'string' && body.trim() === '') {
      return done(null, undefined);
    }
    return defaultJsonParser(req, body as string, done);
  });

  app.register(cors, {
    origin: options.config.CORS_ORIGIN.split(',').map(o => o.trim()),
    credentials: true,
  });

  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: 'Too Many Requests',
      errorCode: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: `Rate limit exceeded, retry in ${context.after}`,
    }),
  });

  // One handler means one store, so both change-password paths share a budget per user.
  app.after(() => {
    app.decorate(
      'changePasswordLimit',
      app.rateLimit({
        max: 5,
        timeWindow: '1 minute',
        keyGenerator: request => request.user?.sub ?? request.ip,
      }),
    );
  });

  app.register(sensible);

  app.register(jwt, {
    secret: resolveSessionSecret({
      configured: options.config.SESSION_SECRET,
      dir: paths.dataDir,
    }),
  });

  // Fastify's default 404 logs "Route <method>:<raw url> not found", which would bypass redaction.
  app.setNotFoundHandler((request, reply) => {
    if (webDir && isAppRoute(request.method, request.url)) return reply.sendFile('index.html');
    return reply
      .status(404)
      .send({ statusCode: 404, error: 'Not Found', message: 'Route not found' });
  });

  app.setErrorHandler(
    (error: Error & { statusCode?: number; errorCode?: string }, request, reply) => {
      const statusCode = error.statusCode ?? 500;
      if (statusCode === 429) {
        request.log.warn(
          {
            event: 'rate_limited',
            ip: clientAddress(request.ip),
            method: request.method,
            route: request.routeOptions.url,
          },
          'Rate limit hit',
        );
        return sendApiError(reply, 429, 'AUTH_RATE_LIMIT_EXCEEDED', error.message);
      }
      if (statusCode === 400 || statusCode === 413 || statusCode === 415) {
        return sendApiError(reply, statusCode, 'VALIDATION_FAILED', error.message);
      }
      // A failed `If-Match` on a public file is the client's condition, not a server error.
      if (statusCode === 412) return reply.status(412).send();
      app.log.error(error);
      return sendApiError(
        reply,
        500,
        'INTERNAL_SERVER_ERROR',
        'An unexpected internal server error occurred.',
      );
    },
  );

  /** Whether a session exists and has not expired; records activity (throttled, ARCH-04). */
  app.decorate('isSessionActive', (sid: string): boolean => {
    const now = new Date();
    const session = findLiveSession(app.db, sid, now);
    if (!session) return false;
    touchSession(app.db, session, now);
    return true;
  });

  const authenticateWith =
    (checkSession: boolean) => async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        type JwtPayload = {
          sub: string;
          username?: string;
          role?: UserRole;
          type?: 'access' | 'refresh';
          sid?: string;
        };

        // Header only: tokens in URLs end up in logs and proxies (DSM-00348); SSE uses tickets.
        const payload = await request.jwtVerify<JwtPayload>();

        if (!payload || payload.type !== 'access') {
          return sendApiError(
            reply,
            401,
            'AUTH_TOKEN_TYPE_INVALID',
            'Invalid token type for authorization',
          );
        }

        if (!payload.sid || (checkSession && !app.isSessionActive(payload.sid))) {
          return sendApiError(reply, 401, 'AUTH_SESSION_INVALID', 'Session is invalid or expired');
        }
      } catch {
        return sendApiError(
          reply,
          401,
          'AUTH_TOKEN_MISSING_OR_INVALID',
          'Invalid or missing authentication token',
        );
      }
      if (checkSession) {
        const refused = await enforceAccountState(app.db, request, reply);
        if (refused) return refused;
        sessionChecked.add(request);
      }
      return enforceRoleGate(request, reply);
    };
  app.decorate('authenticate', authenticateWith(true));
  /** Sign-out: a session that is already gone must still answer 204 (R-OUT-2). */
  app.decorate('authenticateIgnoringSession', authenticateWith(false));

  /**
   * DSM-00348: `EventSource` and a native download cannot send an Authorization header, so a
   * browser uses a single-use ticket instead of the access token. Other clients may still use the
   * header. With `resourceOf`, the ticket opens only the resource it was issued for.
   */
  const authenticateTicket =
    (store: SseTicketStore, resourceOf?: (request: FastifyRequest) => string) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const ticket = (request.query as Record<string, unknown> | undefined)?.ticket;
      if (typeof ticket !== 'string' || ticket.length === 0) {
        return app.authenticate(request, reply);
      }
      const identity = store.consume(ticket);
      if (!identity || (resourceOf && identity.resource !== resourceOf(request))) {
        return sendApiError(
          reply,
          401,
          'AUTH_SSE_TICKET_INVALID',
          'The ticket is invalid, expired or already used',
        );
      }
      if (!identity.sid || !app.isSessionActive(identity.sid)) {
        return sendApiError(reply, 401, 'AUTH_SESSION_INVALID', 'Session is invalid or expired');
      }
      request.user = { ...identity, type: 'access' };
      const refused = await enforceAccountState(app.db, request, reply);
      if (refused) return refused;
      return enforceRoleGate(request, reply);
    };
  app.decorate('authenticateSse', authenticateTicket(app.sseTickets));
  app.decorate(
    'authenticateDownload',
    authenticateTicket(app.downloadTickets, request => {
      const { id, backupId } = request.params as { id: string; backupId: string };
      return `${id}/${backupId}`;
    }),
  );

  app.register(registerHealthRoutes);
  app.register(registerAuditRoutes, { prefix: '/api/v1/audit' });
  app.register(registerAuthRoutes, { prefix: '/api/v1/auth' });
  app.register(registerProfileRoutes, { prefix: '/api/v1/profile' });
  app.register(registerProfileRoutes, { prefix: '/api/v1/auth/profile' });
  app.register(registerSessionsRoutes, { prefix: '/api/v1/auth/sessions' });
  app.register(registerOperatorsRoutes, { prefix: '/api/v1/operators' });
  app.register(registerSetupRoutes, {
    prefix: '/api/v1/setup',
    setupFileDir: paths.dataDir,
  });
  app.register(registerServersRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerModsRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerModulesRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerConfigRoutes, { prefix: '/api/v1/servers' });
  app.register(registerLaunchCommandRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerQueryRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerPlayersRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerTelemetryRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerRestartSchedulesRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerLifecycleRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerLogRetentionRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerUpdateRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerLogRoutes, { prefix: '/api/v1/servers' });
  app.register(registerServerBackupRoutes, { prefix: '/api/v1/servers' });
  app.register(registerRealtimeRoutes, { prefix: '/api/v1/realtime' });
  app.register(registerSteamRoutes, { prefix: '/api/v1/settings/steam' });
  app.register(registerTaskRoutes, { prefix: '/api/v1/tasks' });
  app.register(registerWorkshopRoutes, { prefix: '/api/v1/workshop' });
  registerModuleRoutes(app, modules);

  return app;
}
