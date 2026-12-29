import { z } from 'zod';

import { logSeveritySchema } from './log-severity';

/** Server log kinds DSM can inspect (DSM-00117). */
export const SERVER_LOG_KIND_VALUES = ['rpt', 'adm', 'script', 'crash'] as const;
export const serverLogKindSchema = z.enum(SERVER_LOG_KIND_VALUES);
export type ServerLogKind = z.infer<typeof serverLogKindSchema>;

/** Most lines the initial load returns (DSM-00206). */
export const LOG_TAIL_MAX_LINES = 1000;
/** Most bytes read from the end of the file for the initial load. */
export const LOG_TAIL_MAX_BYTES = 512 * 1024;
/** Lines longer than this are cut (with `…`) so one runaway line cannot flood the viewer. */
export const LOG_LINE_MAX_LENGTH = 16 * 1024;

/** Maximum character length for a server-side search query or regex pattern. */
export const LOG_SEARCH_MAX_QUERY_LENGTH = 200;
/** Default and upper bound for matched lines returned by server-side search. */
export const LOG_SEARCH_DEFAULT_LIMIT = 500;
export const LOG_SEARCH_MAX_LIMIT = 500;
/** Maximum surrounding context lines (`±N`) allowed per search hit. */
export const LOG_SEARCH_MAX_CONTEXT = 2;

export const LOG_SEARCH_MODE_VALUES = ['text', 'regex'] as const;
export const logSearchModeSchema = z.enum(LOG_SEARCH_MODE_VALUES);
export type LogSearchMode = z.infer<typeof logSearchModeSchema>;

export const LOG_SEVERITY_FILTER_VALUES = ['all', 'warning', 'error'] as const;
export const logSeverityFilterSchema = z.enum(LOG_SEVERITY_FILTER_VALUES);
export type LogSeverityFilter = z.infer<typeof logSeverityFilterSchema>;

export const serverLogFileSchema = z.object({
  name: z.string().min(1),
  size: z.number().int().nonnegative(),
  modifiedAt: z.iso.datetime(),
});
export type ServerLogFileDto = z.infer<typeof serverLogFileSchema>;

/** Query for `GET /servers/:id/logs/:kind` and `GET /servers/:id/logs/:kind/download`. */
export const serverLogFileQuerySchema = z.object({
  file: z.string().min(1).optional(),
});
export type ServerLogFileQueryDto = z.input<typeof serverLogFileQuerySchema>;

/** `GET /servers/:id/logs/:kind/files`: available log files of `:kind`, newest first. */
export const serverLogFilesResponseSchema = z.object({
  kind: serverLogKindSchema,
  files: z.array(serverLogFileSchema),
  /** Name of the active (newest) file when the server is running, or `null`. */
  activeFile: z.string().min(1).nullable(),
});
export type ServerLogFilesResponseDto = z.infer<typeof serverLogFilesResponseSchema>;

/** `GET /servers/:id/logs/:kind`: the end of the newest (or selected) log file, read on demand. */
export const serverLogTailSchema = z.object({
  kind: serverLogKindSchema,
  file: serverLogFileSchema.nullable(),
  lines: z.array(z.string()),
  /** Byte position after the last complete line; pass as `from` to the stream. */
  offset: z.number().int().nonnegative(),
  /** Older content exists before the first returned line. */
  truncated: z.boolean(),
  /** 1-based line number of `lines[0]` in the file (line numbers in the viewer). */
  firstLineNumber: z.number().int().positive(),
  /** Complete lines in the file up to `offset`. */
  totalLines: z.number().int().nonnegative(),
  /** The server process is active and this tail targets the newest file, so it may still grow. */
  live: z.boolean(),
});
export type ServerLogTailDto = z.infer<typeof serverLogTailSchema>;

/** Query of `GET /servers/:id/logs/:kind/stream` (besides the SSE `ticket`). */
export const serverLogStreamQuerySchema = z.object({
  ticket: z.string().optional(),
  file: z.string().min(1).optional(),
  from: z.coerce.number().int().nonnegative().default(0),
});
export type ServerLogStreamQueryDto = z.input<typeof serverLogStreamQuerySchema>;

/** SSE event of the log stream: complete lines appended after the previous `offset`. */
export const LOG_LINES_EVENT = 'log.lines';
export const serverLogLinesEventSchema = z.object({
  file: z.string().min(1),
  lines: z.array(z.string()),
  offset: z.number().int().nonnegative(),
});
export type ServerLogLinesEventDto = z.infer<typeof serverLogLinesEventSchema>;

/** SSE event emitted when following the active log and the server starts a newer file (DSM-00209). */
export const LOG_ROTATED_EVENT = 'log.rotated';
export const serverLogRotatedEventSchema = z.object({
  previousFile: z.string().min(1).nullable(),
  file: serverLogFileSchema,
});
export type ServerLogRotatedEventDto = z.infer<typeof serverLogRotatedEventSchema>;

const queryBooleanSchema = z.union([z.boolean(), z.string()]).transform((value, ctx) => {
  if (typeof value === 'boolean') return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0' || normalized === '') return false;
  ctx.addIssue({ code: 'custom', message: 'Expected a boolean value.' });
  return z.NEVER;
});

/** Query of `GET /servers/:id/logs/:kind/search`. */
export const serverLogSearchQuerySchema = z
  .object({
    file: z.string().min(1).optional(),
    q: z.string().max(LOG_SEARCH_MAX_QUERY_LENGTH).default(''),
    mode: logSearchModeSchema.default('text'),
    caseSensitive: queryBooleanSchema.default(false),
    severity: logSeverityFilterSchema.default('all'),
    context: z.coerce.number().int().min(0).max(LOG_SEARCH_MAX_CONTEXT).default(0),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(LOG_SEARCH_MAX_LIMIT)
      .default(LOG_SEARCH_DEFAULT_LIMIT),
  })
  .refine(value => value.q.length > 0 || value.severity !== 'all', {
    error: 'Provide a search query or a severity filter.',
    path: ['q'],
  });
export interface ServerLogSearchQueryDto {
  file?: string;
  q?: string;
  mode?: LogSearchMode;
  caseSensitive?: boolean;
  severity?: LogSeverityFilter;
  context?: number;
  limit?: number;
}
export type ParsedServerLogSearchQueryDto = z.output<typeof serverLogSearchQuerySchema>;

export const serverLogSearchMatchSchema = z.object({
  lineNumber: z.number().int().positive(),
  line: z.string(),
  severity: logSeveritySchema.nullable(),
  /** `true` for a direct match; `false` for a surrounding context line (`±N`). */
  isMatch: z.boolean(),
});
export type ServerLogSearchMatchDto = z.infer<typeof serverLogSearchMatchSchema>;

/** `GET /servers/:id/logs/:kind/search`: server-side search results in chronological order. */
export const serverLogSearchResponseSchema = z.object({
  kind: serverLogKindSchema,
  file: serverLogFileSchema.nullable(),
  matches: z.array(serverLogSearchMatchSchema),
  /** Number of matched lines (excluding surrounding context lines). */
  matchCount: z.number().int().nonnegative(),
  /** True when the search stopped early due to `limit` or time budget. */
  truncated: z.boolean(),
  /** Total bytes scanned from EOF. */
  scannedBytes: z.number().int().nonnegative(),
});
export type ServerLogSearchResponseDto = z.infer<typeof serverLogSearchResponseSchema>;

/** Known DayZ boot/crash fault signatures surfaced in the diagnostics banner (Tier 2). */
export const LOG_DIAGNOSTIC_CODE_VALUES = [
  'native_crash',
  'script_compile_error',
  'mission_load_failed',
  'missing_addon',
  'bikey_mismatch',
  'ce_xml_error',
] as const;
export const logDiagnosticCodeSchema = z.enum(LOG_DIAGNOSTIC_CODE_VALUES);
export type LogDiagnosticCode = z.infer<typeof logDiagnosticCodeSchema>;

export const serverLogDiagnosticSchema = z.object({
  code: logDiagnosticCodeSchema,
  severity: logSeveritySchema,
  lineNumber: z.number().int().positive(),
  line: z.string(),
  /** Literal substring suitable for jumping directly into server-side search. */
  searchHint: z.string().min(1),
});
export type ServerLogDiagnosticDto = z.infer<typeof serverLogDiagnosticSchema>;

export const serverLogIssueGroupSchema = z.object({
  fingerprint: z.string().min(1),
  severity: logSeveritySchema,
  /** Representative log line (without leading clock prefix). */
  sample: z.string().min(1),
  /** First Enforce/RPT stack-trace frame attached to this issue, if any. */
  frame: z.string().nullable(),
  /** Literal substring suitable for passing to `/search?q=...`. */
  searchHint: z.string().min(1),
  count: z.number().int().positive(),
  firstLineNumber: z.number().int().positive(),
  lastLineNumber: z.number().int().positive(),
  firstSeen: z.string().nullable(),
  lastSeen: z.string().nullable(),
});
export type ServerLogIssueGroupDto = z.infer<typeof serverLogIssueGroupSchema>;

/** `GET /servers/:id/logs/:kind/summary`: deduplicated errors/warnings and boot/crash diagnostics. */
export const serverLogSummaryResponseSchema = z.object({
  kind: serverLogKindSchema,
  file: serverLogFileSchema.nullable(),
  errorCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  issues: z.array(serverLogIssueGroupSchema),
  diagnostics: z.array(serverLogDiagnosticSchema),
  /** True when the scan stopped early due to byte cap, time budget, or client abort. */
  truncated: z.boolean(),
  scannedBytes: z.number().int().nonnegative(),
});
export type ServerLogSummaryResponseDto = z.infer<typeof serverLogSummaryResponseSchema>;

/** Structured DayZ `.ADM` event types (Tier 2). */
export const ADM_EVENT_TYPE_VALUES = [
  'connect',
  'disconnect',
  'kill',
  'suicide',
  'died',
  'hit',
  'build',
  'dismantle',
  'place',
  'chat',
  'position',
] as const;
export const admEventTypeSchema = z.enum(ADM_EVENT_TYPE_VALUES);
export type AdmEventType = z.infer<typeof admEventTypeSchema>;

/** Default ADM event types shown when no explicit `types` filter is sent (hides noisy position heartbeats). */
export const DEFAULT_ADM_EVENT_TYPES: readonly AdmEventType[] = ADM_EVENT_TYPE_VALUES.filter(
  type => type !== 'position',
);

export const ADM_EVENTS_DEFAULT_LIMIT = 200;
export const ADM_EVENTS_MAX_LIMIT = 500;

export const admCoordsSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});
export type AdmCoordsDto = z.infer<typeof admCoordsSchema>;

export const admPlayerRefSchema = z.object({
  name: z.string(),
  uid: z.string().nullable(),
  coords: admCoordsSchema.nullable(),
});
export type AdmPlayerRefDto = z.infer<typeof admPlayerRefSchema>;

export const serverAdmEventSchema = z.object({
  lineNumber: z.number().int().positive(),
  timestamp: z.string().nullable(),
  type: admEventTypeSchema,
  player: admPlayerRefSchema,
  /** Second player involved (e.g. attacker in `hit` / `kill`), or `null`. */
  otherPlayer: admPlayerRefSchema.nullable(),
  /** Non-player attacker (Infected, FallDamage) or object built/dismantled/placed. */
  subject: z.string().nullable(),
  weapon: z.string().nullable(),
  damage: z.number().nullable(),
  zone: z.string().nullable(),
  distance: z.number().nullable(),
  message: z.string().nullable(),
  raw: z.string(),
});
export type ServerAdmEventDto = z.infer<typeof serverAdmEventSchema>;

export interface ServerAdmEventsQueryDto {
  file?: string;
  /** Comma-separated `AdmEventType` list; omit for all non-position events. */
  types?: string;
  /** Case-insensitive player name or Bohemia UID substring filter. */
  player?: string;
  limit?: number;
}

const admTypesQuerySchema = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (!value || value.trim().length === 0) {
      return [...DEFAULT_ADM_EVENT_TYPES];
    }
    const items = value
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const parsed: AdmEventType[] = [];
    for (const item of items) {
      const result = admEventTypeSchema.safeParse(item);
      if (!result.success) {
        ctx.addIssue({ code: 'custom', message: `Unknown ADM event type '${item}'.` });
        return z.NEVER;
      }
      parsed.push(result.data);
    }
    return parsed;
  });

export const serverAdmEventsQuerySchema = z.object({
  file: z.string().min(1).optional(),
  types: admTypesQuerySchema,
  player: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(ADM_EVENTS_MAX_LIMIT).default(ADM_EVENTS_DEFAULT_LIMIT),
});
export type ParsedServerAdmEventsQueryDto = z.output<typeof serverAdmEventsQuerySchema>;

/** `GET /servers/:id/logs/adm/events`: structured ADM events, newest first. */
export const serverAdmEventsResponseSchema = z.object({
  file: serverLogFileSchema.nullable(),
  events: z.array(serverAdmEventSchema),
  truncated: z.boolean(),
  scannedBytes: z.number().int().nonnegative(),
});
export type ServerAdmEventsResponseDto = z.infer<typeof serverAdmEventsResponseSchema>;

/** Shared SSE event broadcast when `ServerLogMonitor` detects a fault or error storm (Tier 3). */
export const SERVER_LOG_ALERT_EVENT = 'server.log.alert';

export const LOG_ALERT_KIND_VALUES = ['diagnostic', 'error_storm'] as const;
export const logAlertKindSchema = z.enum(LOG_ALERT_KIND_VALUES);
export type LogAlertKind = z.infer<typeof logAlertKindSchema>;

export const serverLogAlertSchema = z.object({
  id: z.string().min(1),
  serverId: z.string().min(1),
  serverName: z.string().min(1),
  kind: serverLogKindSchema,
  file: z.string().min(1),
  alertKind: logAlertKindSchema,
  severity: logSeveritySchema,
  diagnosticCode: logDiagnosticCodeSchema.nullable(),
  message: z.string().min(1),
  searchHint: z.string().min(1),
  count: z.number().int().positive(),
  at: z.iso.datetime(),
});
export type ServerLogAlertDto = z.infer<typeof serverLogAlertSchema>;

/** `GET /servers/:id/logs/alerts`: recent in-memory log alerts for a server, newest first. */
export const serverLogAlertsResponseSchema = z.object({
  alerts: z.array(serverLogAlertSchema),
});
export type ServerLogAlertsResponseDto = z.infer<typeof serverLogAlertsResponseSchema>;
