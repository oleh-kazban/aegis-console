import { z } from 'zod';

export const AUDIT_ACTIONS = [
  'serverStart',
  'serverStop',
  'serverRestart',
  'serverStopCancel',
  'serverForceStop',
  'serverBroadcast',
  'serverCrash',
  'serverAutoRestart',
  'serverAutoStart',
  'serverAutoRestartGaveUp',
  'serverAutoStartFailed',
  'serverUpdate',
  'serverAdd',
  'serverEdit',
  'serverDelete',
  'configSave',
  'configBootstrap',
  'configRestore',
  'battleyeSync',
  'modAdd',
  'modImport',
  'modEdit',
  'modDelete',
  'modReorder',
  'modDownload',
  'modVerify',
  'modReplaceFolders',
  'backupCreate',
  'backupRestore',
  'serverWipe',
  'backupDelete',
  'backupDownload',
  'backupRetention',
  'backupPrune',
  'scheduledBackupFailed',
  'playerKick',
  'playerBan',
  'playerUnban',
  'whitelistAdd',
  'whitelistRemove',
  'scheduleAdd',
  'scheduleEdit',
  'scheduleDelete',
  'logRetention',
  'logCleanup',
  'logArchiveRestore',
  'logArchiveDelete',
  'logAlertsClear',
  'moduleEnable',
  'moduleDisable',
  'moduleAuto',
  'moduleItemAdd',
  'moduleItemChange',
  'moduleItemRemove',
  'steamSettings',
  'steamSessionClear',
  'steamSignIn',
  'steamChallengeAnswer',
  'steamChallengeAbort',
  'steamcmdInstall',
  'taskCancel',
  'operatorCreate',
  'operatorDisable',
  'operatorEnable',
  'operatorResetPassword',
  'operatorRevokeSessions',
  'operatorSessionDelete',
  'operatorDelete',
  'rootSetup',
  'profileEdit',
  'passwordChange',
  'sessionEnd',
  'sessionsEndOthers',
  'scheduledRestart',
  'signIn',
  'signInFailed',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_PAGE_SIZE = 25;

export const auditDetailsSchema = z.object({
  delaySec: z.number().int().nonnegative().optional(),
  count: z.number().int().nonnegative().optional(),
  /** Mods an import in replace mode took out. */
  removedCount: z.number().int().nonnegative().optional(),
  /** Free text; a code (`wrong_password`, `unknown_user`, `disabled`, `too_many_attempts`) on a failed sign-in. */
  reason: z.string().optional(),
  /** Text sent to all players. */
  message: z.string().optional(),
  /** Ban length; 0 is permanent. */
  durationMinutes: z.number().int().nonnegative().optional(),
});
export type AuditDetailsDto = z.infer<typeof auditDetailsSchema>;

export const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  /** `system`, or `user:<name>`. */
  actor: z
    .string()
    .max(200)
    .refine(value => value === 'system' || value.startsWith('user:'), 'Unknown operator filter.')
    .optional(),
  serverId: z.uuid().optional(),
  failedSignIns: z.enum(['true', 'false']).default('true'),
});
export type AuditQueryDto = z.input<typeof auditQuerySchema>;

export const auditActorTypeSchema = z.enum(['user', 'system', 'none']);
export type AuditActorType = z.infer<typeof auditActorTypeSchema>;

export const auditEntrySchema = z.object({
  id: z.number().int(),
  at: z.iso.datetime(),
  firstAt: z.iso.datetime(),
  /** A string, so a code from a newer build still parses. */
  action: z.string(),
  actorType: auditActorTypeSchema,
  actor: z.string().nullable(),
  serverId: z.string().nullable(),
  serverName: z.string().nullable(),
  target: z.string().nullable(),
  clientAddress: z.string().nullable(),
  attempts: z.number().int().positive(),
  details: auditDetailsSchema.nullable(),
});
export type AuditEntryDto = z.infer<typeof auditEntrySchema>;

export const auditListResponseSchema = z.object({
  entries: z.array(auditEntrySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});
export type AuditListResponseDto = z.infer<typeof auditListResponseSchema>;

export const auditFiltersResponseSchema = z.object({
  operators: z.array(z.string()),
  servers: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type AuditFiltersResponseDto = z.infer<typeof auditFiltersResponseSchema>;
