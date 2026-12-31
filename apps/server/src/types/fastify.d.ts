import type { FastifyReply, preHandlerAsyncHookHandler } from 'fastify';

import type { AuditAction, AuditDetailsDto, UserRole } from '@aegis/api-contracts';
import type { DatabaseInstance, DsmDatabase } from '@aegis/database';

import type { DataPaths } from '../config/data-dir';
import type { AuditLog } from '../services/audit/audit-log.service';
import type { ServerBackupService } from '../services/backups/server-backup.service';
import type { LoginAttemptGuard } from '../services/identity/attempt-guard';
import type { ServerLogCleanupService } from '../services/logs/server-log-cleanup';
import type { ServerLogMonitor } from '../services/logs/server-log-monitor';
import type { ModuleStateService } from '../services/modules/module-state.service';
import type { PlayerListService } from '../services/players/player-list.service';
import type { PlayerModerationService } from '../services/players/player-moderation.service';
import type { PlayerRosterService } from '../services/players/player-roster.service';
import type { PlayerTracker } from '../services/players/player-tracker';
import type { PlayerWhitelistService } from '../services/players/player-whitelist.service';
import type { ServerQueryService } from '../services/query/server-query.service';
import type { SseHub } from '../services/realtime/sse-hub';
import type { SseTicketStore } from '../services/realtime/sse-ticket-store';
import type { ModService } from '../services/server/mod.service';
import type { RestartScheduleService } from '../services/server/restart-schedule.service';
import type { RestartSchedulerService } from '../services/server/restart-scheduler.service';
import type { ServerService } from '../services/server/server.service';
import type { ServerDzConfigService } from '../services/server/server-dz-config.service';
import type { ServerLifecycleService } from '../services/server/server-lifecycle.service';
import type { ModReplaceService } from '../services/steam/mod-replace.service';
import type { ModSyncService } from '../services/steam/mod-sync.service';
import type { ServerUpdateService } from '../services/steam/server-update.service';
import type { SteamHealthService } from '../services/steam/steam-health.service';
import type { SteamSettingsService } from '../services/steam/steam-settings.service';
import type { BackgroundTaskRegistry } from '../services/tasks/task-registry.service';
import type { ServerTelemetryService } from '../services/telemetry/server-telemetry.service';
declare module 'fastify' {
  interface FastifyContextConfig {
    /** The audit record an accepted request writes; `false` for none. */
    audit?: AuditAction | false;
  }
  interface FastifyRequest {
    /** The server of a `/servers/:id` request, read before the handler ran. */
    auditServer?: { id: string; name: string };
    /** What the handler adds to the audit record. Never secrets. */
    auditNote?: {
      /** Overrides the route's action; `false` for no record. */
      action?: AuditAction | false;
      /** Something was changed although the answer is an error: record it anyway. */
      partial?: boolean;
      actor?: string;
      server?: { id: string; name: string };
      target?: string;
      clientAddress?: string;
      details?: AuditDetailsDto;
    };
  }
  interface FastifyInstance {
    auditLog: AuditLog;
    moduleState: ModuleStateService;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Like `authenticate`, but does not require the session row to exist (sign-out). */
    authenticateIgnoringSession: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Ticket (`?ticket=`, DSM-00348) or Authorization header, for SSE streams. */
    authenticateSse: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Ticket bound to one backup, or Authorization header, for a backup download. */
    authenticateDownload: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    db: DsmDatabase;
    sqlite: DatabaseInstance['sqlite'];
    closeDb: () => void;
    sseHub: SseHub;
    /** Single-use SSE tickets (DSM-00348). */
    sseTickets: SseTicketStore;
    /** Single-use backup download tickets. */
    downloadTickets: SseTicketStore;
    /** Failed sign-in counters, in memory. */
    loginGuard: LoginAttemptGuard;
    /** One shared limiter for both change-password paths, keyed by user id. */
    changePasswordLimit: preHandlerAsyncHookHandler;
    /** Whether a session exists and has not expired; records activity. */
    isSessionActive: (sid: string) => boolean;
    lifecycle: ServerLifecycleService;
    /** Resolved locations inside the data folder (`DSM_DATA_DIR`). */
    dataPaths: DataPaths;
    serverDzConfig: ServerDzConfigService;
    serverBackups: ServerBackupService;
    serverService: ServerService;
    modService: ModService;
    restartScheduleService: RestartScheduleService;
    restartScheduler: RestartSchedulerService;
    serverQuery: ServerQueryService;
    playerList: PlayerListService;
    playerRoster: PlayerRosterService;
    playerTracker: PlayerTracker;
    playerModeration: PlayerModerationService;
    playerWhitelist: PlayerWhitelistService;
    telemetry: ServerTelemetryService;
    logMonitor: ServerLogMonitor;
    logCleanup: ServerLogCleanupService;
    steamHealth: SteamHealthService;
    steamSettingsService: SteamSettingsService;
    taskRegistry: BackgroundTaskRegistry;
    modSync: ModSyncService;
    modReplace: ModReplaceService;
    serverUpdate: ServerUpdateService;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: {
      sub: string;
      username?: string;
      role?: UserRole;
      type?: 'access' | 'refresh';
      sid: string;
      jti?: string;
    };
    user: {
      sub: string;
      username?: string;
      role?: UserRole;
      type?: 'access' | 'refresh';
      sid: string;
      jti?: string;
    };
  }
}
