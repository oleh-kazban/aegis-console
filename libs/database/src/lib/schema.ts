import { desc } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import {
  CONFIG_FILE_KIND_VALUES,
  CONFIG_REVISION_SOURCE_VALUES,
  DEFAULT_GAME_PORT,
  DEFAULT_PLAYER_WARNING_MINUTES,
  DEFAULT_QUERY_PORT,
  DEFAULT_RCON_PORT,
  EMPTY_LAUNCH_OPTIONS,
  type LaunchOptionsDto,
  MOD_LOAD_TARGET,
  MOD_LOAD_TARGET_VALUES,
  MOD_SOURCE_TYPE,
  MOD_SOURCE_TYPE_VALUES,
  SERVER_EXIT_REASON_VALUES,
  SERVER_STATUS,
  SERVER_STATUS_VALUES,
  type ServerAutoStartProblemDto,
  SUPPORTED_LOCALES,
  USER_ROLE_VALUES,
} from '@aegis/api-contracts';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name'),
  email: text('email'),
  role: text('role', { enum: USER_ROLE_VALUES }).notNull().default('admin'),
  timezone: text('timezone').notNull().default('UTC'),
  timeFormat: text('time_format', { enum: ['12h', '24h'] })
    .notNull()
    .default('24h'),
  locale: text('locale', { enum: SUPPORTED_LOCALES }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp' }),
  mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
  disabled: integer('disabled', { mode: 'boolean' }).notNull().default(false),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
  lastActiveAt: integer('last_active_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  refreshJti: text('refresh_jti'),
  previousRefreshJti: text('previous_refresh_jti'),
  refreshRotatedAt: integer('refresh_rotated_at', { mode: 'timestamp_ms' }),
});

export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;

export const servers = sqliteTable('servers', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  status: text('status', { enum: SERVER_STATUS_VALUES }).notNull().default(SERVER_STATUS.STOPPED),
  installPath: text('install_path').notNull(),
  profilePath: text('profile_path').notNull(),
  missionPath: text('mission_path').notNull(),
  gamePort: integer('game_port').notNull().default(DEFAULT_GAME_PORT),
  queryPort: integer('query_port').notNull().default(DEFAULT_QUERY_PORT),
  rconPort: integer('rcon_port').notNull().default(DEFAULT_RCON_PORT),
  rconIp: text('rcon_ip').notNull().default('127.0.0.1'),
  publicAddress: text('public_address'),
  playerMessageLanguage: text('player_message_language', { enum: SUPPORTED_LOCALES })
    .notNull()
    .default('en-US'),
  playerWarningMinutes: text('player_warning_minutes', { mode: 'json' })
    .$type<number[]>()
    .notNull()
    .default([...DEFAULT_PLAYER_WARNING_MINUTES]),
  maxPlayers: integer('max_players').notNull().default(60),
  rconPassword: text('rcon_password'),
  rconPasswordEncrypted: text('rcon_password_encrypted'),
  launchOptions: text('launch_options', { mode: 'json' })
    .$type<LaunchOptionsDto>()
    .notNull()
    .default(EMPTY_LAUNCH_OPTIONS),
  // Tracked DayZ process (DSM-00162): identity used to re-adopt it after DSM restarts.
  processPid: integer('process_pid'),
  processStartToken: text('process_start_token'),
  processStartedAt: integer('process_started_at', { mode: 'timestamp_ms' }),
  lastExitReason: text('last_exit_reason', { enum: SERVER_EXIT_REASON_VALUES }),
  lastExitCode: integer('last_exit_code'),
  lastExitSignal: text('last_exit_signal'),
  lastExitAt: integer('last_exit_at', { mode: 'timestamp_ms' }),
  // Delayed graceful stop (DSM-00167): persisted so it survives a DSM restart.
  pendingStopAt: integer('pending_stop_at', { mode: 'timestamp_ms' }),
  pendingStopRequestedAt: integer('pending_stop_requested_at', { mode: 'timestamp_ms' }),
  // Start again once the current or pending stop completes (DSM-00168).
  restartRequested: integer('restart_requested', { mode: 'boolean' }).notNull().default(false),
  // Daily schedule that owns the pending stop; null for an operator's stop or restart.
  pendingStopScheduleId: text('pending_stop_schedule_id'),
  // Daily schedule whose restart is stopping the server; null for an operator's stop or restart.
  restartScheduleId: text('restart_schedule_id'),
  // Unattended running (DSM-00417/00418): the two switches and the crash-loop state.
  autoRestart: integer('auto_restart', { mode: 'boolean' }).notNull().default(false),
  startWithAegis: integer('start_with_aegis', { mode: 'boolean' }).notNull().default(false),
  // The current run was started by Aegis on its own.
  autoStarted: integer('auto_started', { mode: 'boolean' }).notNull().default(false),
  autoRestartTimes: text('auto_restart_times', { mode: 'json' })
    .$type<number[]>()
    .notNull()
    .default([]),
  autoRestartDueAt: integer('auto_restart_due_at', { mode: 'timestamp_ms' }),
  autoStartProblem: text('auto_start_problem', { mode: 'json' }).$type<ServerAutoStartProblemDto>(),
  // Keep only the latest N manual and before-restart backups; null keeps all.
  backupKeepLast: integer('backup_keep_last'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export type Server = typeof servers.$inferSelect;
export type NewServer = typeof servers.$inferInsert;

export const steamSettings = sqliteTable('steam_settings', {
  id: text('id').primaryKey(),
  steamCmdPath: text('steam_cmd_path'),
  steamWorkshopPath: text('steam_workshop_path'),
  steamMetaPath: text('steam_meta_path'),
  authMode: text('auth_mode', { enum: ['anonymous', 'account'] })
    .notNull()
    .default('anonymous'),
  steamUsername: text('steam_username'),
  steamPasswordEncrypted: text('steam_password_encrypted'),
  gameServerAppId: integer('game_server_app_id').notNull().default(223350),
  workshopAppId: integer('workshop_app_id').notNull().default(221100),
  branch: text('branch').notNull().default('public'),
  branchPasswordEncrypted: text('branch_password_encrypted'),
  steamWebApiKeyEncrypted: text('steam_web_api_key_encrypted'),
  sessionStatus: text('session_status', {
    enum: ['UNAUTHENTICATED', 'AUTHENTICATED', 'CHALLENGE_REQUIRED', 'EXPIRED'],
  })
    .notNull()
    .default('UNAUTHENTICATED'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export type SteamSettings = typeof steamSettings.$inferSelect;
export type NewSteamSettings = typeof steamSettings.$inferInsert;

export const serverMods = sqliteTable('server_mods', {
  id: text('id').primaryKey(),
  serverId: text('server_id')
    .notNull()
    .references(() => servers.id, { onDelete: 'cascade' }),
  sourceType: text('source_type', { enum: MOD_SOURCE_TYPE_VALUES })
    .notNull()
    .default(MOD_SOURCE_TYPE.WORKSHOP),
  loadTarget: text('load_target', { enum: MOD_LOAD_TARGET_VALUES })
    .notNull()
    .default(MOD_LOAD_TARGET.CLIENT_SERVER),
  workshopId: text('workshop_id'),
  folderName: text('folder_name').notNull(),
  name: text('name').notNull(),
  sizeBytes: integer('size_bytes'),
  remoteUpdatedAt: integer('remote_updated_at', { mode: 'timestamp' }),
  remoteCheckedAt: integer('remote_checked_at', { mode: 'timestamp' }),
  syncedWorkshopUpdatedAt: integer('synced_workshop_updated_at', { mode: 'timestamp' }),
  lastSyncedAt: integer('last_synced_at', { mode: 'timestamp' }),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  loadOrder: integer('load_order').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export type ServerMod = typeof serverMods.$inferSelect;
export type NewServerMod = typeof serverMods.$inferInsert;

export const configEditLocks = sqliteTable(
  'config_edit_locks',
  {
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    fileKind: text('file_kind', { enum: CONFIG_FILE_KIND_VALUES }).notNull(),
    sessionToken: text('session_token').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    acquiredAt: integer('acquired_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  },
  table => [primaryKey({ columns: [table.serverId, table.fileKind] })],
);

export type ConfigEditLock = typeof configEditLocks.$inferSelect;
export type NewConfigEditLock = typeof configEditLocks.$inferInsert;

export const serverConfigRevisions = sqliteTable(
  'server_config_revisions',
  {
    id: text('id').primaryKey(),
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    fileKind: text('file_kind', { enum: CONFIG_FILE_KIND_VALUES }).notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    source: text('source', { enum: CONFIG_REVISION_SOURCE_VALUES }).notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  table => [
    index('idx_server_config_revisions_server_kind_created').on(
      table.serverId,
      table.fileKind,
      desc(table.createdAt),
    ),
  ],
);

export type ServerConfigRevision = typeof serverConfigRevisions.$inferSelect;
export type NewServerConfigRevision = typeof serverConfigRevisions.$inferInsert;

export const serverRestartSchedules = sqliteTable(
  'server_restart_schedules',
  {
    id: text('id').primaryKey(),
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    timeOfDay: text('time_of_day').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    backupBefore: integer('backup_before', { mode: 'boolean' }).notNull().default(false),
    // Latest occurrence already started or skipped, so it never runs again.
    lastHandledAt: integer('last_handled_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  },
  table => [
    uniqueIndex('uidx_server_restart_schedules_server_time').on(table.serverId, table.timeOfDay),
  ],
);

export type ServerRestartSchedule = typeof serverRestartSchedules.$inferSelect;
export type NewServerRestartSchedule = typeof serverRestartSchedules.$inferInsert;

export const serverPlayers = sqliteTable(
  'server_players',
  {
    id: text('id').primaryKey(),
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    guid: text('guid').notNull(),
    lastName: text('last_name').notNull(),
    /** `''` when the player was only seen in a log. */
    lastIp: text('last_ip').notNull(),
    steam64: text('steam64'),
    firstSeenAt: integer('first_seen_at', { mode: 'timestamp_ms' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
  },
  table => [
    uniqueIndex('uidx_server_players_server_guid').on(table.serverId, table.guid),
    index('idx_server_players_server_last_seen').on(table.serverId, desc(table.lastSeenAt)),
  ],
);

export type ServerPlayerRecord = typeof serverPlayers.$inferSelect;
export type NewServerPlayerRecord = typeof serverPlayers.$inferInsert;

/** How far each RPT log of a server has been read for player identities. */
export const serverRptCursors = sqliteTable(
  'server_rpt_cursors',
  {
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    offset: integer('offset').notNull(),
    lastLineAt: integer('last_line_at', { mode: 'timestamp_ms' }).notNull(),
  },
  table => [primaryKey({ columns: [table.serverId, table.fileName] })],
);

/** Per-server module override; no row means Auto (DSM-00394). */
export const serverModuleSettings = sqliteTable(
  'server_module_settings',
  {
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    moduleId: text('module_id').notNull(),
    state: text('state', { enum: ['on', 'off'] }).notNull(),
  },
  table => [primaryKey({ columns: [table.serverId, table.moduleId] })],
);

export type ServerModuleSettingRecord = typeof serverModuleSettings.$inferSelect;

/** Per-server DayZ log retention, archiving, and crash-dump pruning policy (DSM-00382). */
export const serverLogRetentionPolicies = sqliteTable('server_log_retention_policies', {
  serverId: text('server_id')
    .primaryKey()
    .references(() => servers.id, { onDelete: 'cascade' }),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  hotRetentionDays: integer('hot_retention_days').notNull().default(7),
  archiveEnabled: integer('archive_enabled', { mode: 'boolean' }).notNull().default(true),
  archiveRetentionDays: integer('archive_retention_days').default(30),
  maxArchiveBytes: integer('max_archive_bytes'),
  maxCrashDumps: integer('max_crash_dumps').notNull().default(5),
  runOnStop: integer('run_on_stop', { mode: 'boolean' }).notNull().default(true),
  dailySweepEnabled: integer('daily_sweep_enabled', { mode: 'boolean' }).notNull().default(true),
  lastRunAt: integer('last_run_at', { mode: 'timestamp_ms' }),
  lastRunSummaryJson: text('last_run_summary_json'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export type ServerLogRetentionPolicyRecord = typeof serverLogRetentionPolicies.$inferSelect;
export type NewServerLogRetentionPolicyRecord = typeof serverLogRetentionPolicies.$inferInsert;

/** Tracks `.bikey` files copied by Aegis into `<installPath>/keys/` per mod (DSM-00337/00338). */
export const serverModKeys = sqliteTable(
  'server_mod_keys',
  {
    id: text('id').primaryKey(),
    serverId: text('server_id')
      .notNull()
      .references(() => servers.id, { onDelete: 'cascade' }),
    modId: text('mod_id')
      .notNull()
      .references(() => serverMods.id, { onDelete: 'cascade' }),
    keyFileName: text('key_file_name').notNull(),
    keyFileNameLower: text('key_file_name_lower').notNull(),
    sourceRelPath: text('source_rel_path').notNull(),
    sha256: text('sha256').notNull(),
    copiedAt: integer('copied_at', { mode: 'timestamp_ms' }).notNull(),
  },
  table => [
    uniqueIndex('uidx_server_mod_keys_server_mod_file').on(
      table.serverId,
      table.modId,
      table.keyFileNameLower,
    ),
    index('idx_server_mod_keys_server_file').on(table.serverId, table.keyFileNameLower),
  ],
);

export type ServerModKeyRecord = typeof serverModKeys.$inferSelect;
export type NewServerModKeyRecord = typeof serverModKeys.$inferInsert;

/** Who did what and when. Names are copied in: a record outlives its account and server. */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** Milliseconds; the last attempt of a collapsed failed sign-in. */
    at: integer('at').notNull(),
    firstAt: integer('first_at').notNull(),
    action: text('action').notNull(),
    actorType: text('actor_type', { enum: ['user', 'system', 'none'] }).notNull(),
    actor: text('actor'),
    serverId: text('server_id'),
    serverName: text('server_name'),
    target: text('target'),
    clientAddress: text('client_address'),
    attempts: integer('attempts').notNull().default(1),
    /** JSON, `AuditDetailsDto`. */
    details: text('details'),
  },
  table => [
    index('idx_audit_log_at').on(desc(table.at), desc(table.id)),
    index('idx_audit_log_actor').on(table.actorType, table.actor, desc(table.at)),
    index('idx_audit_log_server').on(table.serverId, desc(table.at)),
    index('idx_audit_log_action').on(table.action, desc(table.at)),
  ],
);

export type AuditLogRecord = typeof auditLog.$inferSelect;
