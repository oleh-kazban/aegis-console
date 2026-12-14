import { z } from 'zod';

/** Why a server's player list is not available (DSM-00194). */
export const SERVER_PLAYERS_UNAVAILABLE_REASON = {
  NOT_RUNNING: 'not-running',
  NOT_CONFIGURED: 'not-configured',
  SECRET_UNAVAILABLE: 'secret-unavailable',
  LOGIN_FAILED: 'login-failed',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  BAD_RESPONSE: 'bad-response',
} as const;

export const serverPlayersUnavailableReasonSchema = z.enum(SERVER_PLAYERS_UNAVAILABLE_REASON);
export type ServerPlayersUnavailableReason = z.infer<typeof serverPlayersUnavailableReasonSchema>;

/** One connected player as BattlEye RCON reports it. */
export const serverPlayerSchema = z.object({
  slot: z.number().int().nonnegative(),
  name: z.string(),
  /** BattlEye GUID; `null` before the server has one. */
  guid: z.string().nullable(),
  ip: z.string(),
  /** Milliseconds; `null` while the player is connecting. */
  ping: z.number().int().nonnegative().nullable(),
  lobby: z.boolean(),
});
export type ServerPlayerDto = z.infer<typeof serverPlayerSchema>;

const BATTLEYE_GUID_REGEX = /^[0-9a-fA-F]{32}$/;
const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const PRINTABLE_SINGLE_LINE_ASCII_REGEX = /^[\x20-\x7e]*$/;

export const MODERATION_REASON_MAX_LENGTH = 200;
export const BAN_DURATION_MAX_MINUTES = 525_600; // 1 year in minutes; 0 = permanent

export const BAN_DURATION_PRESET = {
  ONE_HOUR: 60,
  ONE_DAY: 1_440,
  SEVEN_DAYS: 10_080,
  PERMANENT: 0,
} as const;

export const banTargetTypeSchema = z.enum(['guid', 'ip']);
export type BanTargetType = z.infer<typeof banTargetTypeSchema>;

export const banTargetSchema = z
  .string()
  .trim()
  .refine(value => BATTLEYE_GUID_REGEX.test(value) || IPV4_REGEX.test(value), {
    error: 'Ban target must be a 32-character BattlEye GUID or valid IPv4 address',
  })
  .transform(value => (BATTLEYE_GUID_REGEX.test(value) ? value.toLowerCase() : value));

export const moderationReasonSchema = z
  .string()
  .trim()
  .max(MODERATION_REASON_MAX_LENGTH)
  .refine(value => PRINTABLE_SINGLE_LINE_ASCII_REGEX.test(value), {
    error: 'Reason must use single-line printable ASCII characters',
  })
  .default('');

const battleyeGuidSchema = z
  .string()
  .trim()
  .regex(BATTLEYE_GUID_REGEX)
  .transform(value => value.toLowerCase());

/** What happened to the running server's ban list after `bans.txt` changed. */
export const banReloadSchema = z.enum(['reloaded', 'not-running', 'not-reloaded']);
export type BanReloadDto = z.infer<typeof banReloadSchema>;

export const playerSlotParamsSchema = z.object({
  id: z.uuid(),
  slot: z.coerce.number().int().min(0).max(999),
});
export type PlayerSlotParamsDto = z.infer<typeof playerSlotParamsSchema>;

/** `POST /api/v1/servers/:id/players/:slot/kick` (DSM-00197). */
export const kickPlayerRequestSchema = z.object({
  /** The player the operator saw in the slot; nothing is sent when the slot holds another. */
  guid: battleyeGuidSchema,
  reason: moderationReasonSchema.optional().default(''),
});
export type KickPlayerRequestDto = z.input<typeof kickPlayerRequestSchema>;

export const kickPlayerResponseSchema = z.object({
  kicked: z.literal(true),
  slot: z.number().int().nonnegative(),
  reason: z.string(),
});
export type KickPlayerResponseDto = z.infer<typeof kickPlayerResponseSchema>;

/** `POST /api/v1/servers/:id/players/:slot/ban` (DSM-00198). `durationMinutes === 0` is permanent. */
export const banPlayerRequestSchema = z.object({
  guid: battleyeGuidSchema,
  durationMinutes: z.number().int().min(0).max(BAN_DURATION_MAX_MINUTES),
  reason: moderationReasonSchema.optional().default(''),
});
export type BanPlayerRequestDto = z.input<typeof banPlayerRequestSchema>;

export const banPlayerResponseSchema = z.object({
  banned: z.literal(true),
  slot: z.number().int().nonnegative(),
  durationMinutes: z.number().int().nonnegative(),
  reason: z.string(),
});
export type BanPlayerResponseDto = z.infer<typeof banPlayerResponseSchema>;

/** One active entry in BattlEye `bans.txt` (DSM-00199). `expiresAt: null` is permanent. */
export const serverBanSchema = z.object({
  target: z.string().min(1),
  targetType: banTargetTypeSchema,
  expiresAt: z.iso.datetime().nullable(),
  reason: z.string(),
});
export type ServerBanDto = z.infer<typeof serverBanSchema>;

/** One player identity on a server: online, stored, banned and whitelisted states in one row. */
export const serverPlayerRowSchema = z.object({
  /** `<guid>`, `uid:<uid>`, `ip:<ip>` or `slot:<n>`. */
  key: z.string().min(1),
  /** The nickname; for a never-seen whitelist row, the note. */
  name: z.string().nullable(),
  steam64: z.string().nullable(),
  uid: z.string().nullable(),
  guid: z.string().nullable(),
  ip: z.string().nullable(),
  ping: z.number().int().nonnegative().nullable(),
  slot: z.number().int().nonnegative().nullable(),
  lobby: z.boolean(),
  online: z.boolean(),
  /** `null`: never seen. Online rows carry the time of the live list. */
  lastSeenAt: z.iso.datetime().nullable(),
  /** Active bans only. */
  ban: serverBanSchema.nullable(),
  whitelist: z.object({ comment: z.string() }).nullable(),
});
export type ServerPlayerRowDto = z.infer<typeof serverPlayerRowSchema>;

const playerRowsShape = {
  rows: z.array(serverPlayerRowSchema),
  /** `false`: `bans.txt` could not be read, so no row says whether it is banned. */
  bansAvailable: z.boolean(),
  whitelistAvailable: z.boolean(),
  /** `enableWhitelist` in `serverDZ.cfg`; `null` when unknown. */
  whitelistEnabled: z.boolean().nullable(),
};

/**
 * `GET /api/v1/servers/:id/players`. An unavailable live list is a normal answer, not an error,
 * so the page can poll it without error toasts. Stored rows come with both branches.
 */
export const serverPlayersSchema = z.discriminatedUnion('available', [
  z.object({ available: z.literal(true), queriedAt: z.iso.datetime(), ...playerRowsShape }),
  z.object({
    available: z.literal(false),
    reason: serverPlayersUnavailableReasonSchema,
    ...playerRowsShape,
  }),
]);
export type ServerPlayersDto = z.infer<typeof serverPlayersSchema>;

/** `POST /api/v1/servers/:id/bans` — add an offline ban by GUID or IP (DSM-00199). */
export const createServerBanRequestSchema = z.object({
  target: banTargetSchema,
  durationMinutes: z.number().int().min(0).max(BAN_DURATION_MAX_MINUTES),
  reason: moderationReasonSchema.optional().default(''),
});
export type CreateServerBanRequestDto = z.input<typeof createServerBanRequestSchema>;

export const createServerBanResponseSchema = z.object({
  ban: serverBanSchema,
  reload: banReloadSchema,
});
export type CreateServerBanResponseDto = z.infer<typeof createServerBanResponseSchema>;

export const removeServerBanParamsSchema = z.object({
  id: z.uuid(),
  target: banTargetSchema,
});
export type RemoveServerBanParamsDto = z.infer<typeof removeServerBanParamsSchema>;

export const removeServerBanResponseSchema = z.object({
  removed: z.literal(true),
  target: z.string().min(1),
  reload: banReloadSchema,
});
export type RemoveServerBanResponseDto = z.infer<typeof removeServerBanResponseSchema>;

const STEAM64_REGEX = /^\d{17}$/;
const BOHEMIA_UID_REGEX = /^[A-Za-z0-9+/_-]{43}=$/;
const SINGLE_LINE_CONTROL_REGEX = /[\r\n\0]/;

export const WHITELIST_COMMENT_MAX_LENGTH = 120;
export const WHITELIST_BULK_MAX_ENTRIES = 200;

export const whitelistIdTypeSchema = z.enum(['steam64', 'bohemia']);
export type WhitelistIdTypeDto = z.infer<typeof whitelistIdTypeSchema>;

export const whitelistIdSchema = z
  .string()
  .trim()
  .refine(value => STEAM64_REGEX.test(value) || BOHEMIA_UID_REGEX.test(value), {
    error: 'Player ID must be a 17-digit Steam64 ID or 44-character Bohemia UID',
  });

export const whitelistCommentSchema = z
  .string()
  .trim()
  .max(WHITELIST_COMMENT_MAX_LENGTH)
  .refine(value => !SINGLE_LINE_CONTROL_REGEX.test(value), {
    error: 'Comment must be a single line without control characters',
  })
  .default('');

/** One entry parsed from `<installPath>/whitelist.txt` (DSM-00204). */
export const serverWhitelistEntrySchema = z.object({
  id: z.string().min(1),
  idType: whitelistIdTypeSchema,
  comment: z.string(),
});
export type ServerWhitelistEntryDto = z.infer<typeof serverWhitelistEntrySchema>;

export const addWhitelistEntriesRequestSchema = z.object({
  entries: z
    .array(
      z.object({
        id: whitelistIdSchema,
        comment: whitelistCommentSchema.optional().default(''),
      }),
    )
    .min(1)
    .max(WHITELIST_BULK_MAX_ENTRIES),
});
export type AddWhitelistEntriesRequestDto = z.input<typeof addWhitelistEntriesRequestSchema>;

export const addWhitelistEntriesResponseSchema = z.object({
  added: z.array(serverWhitelistEntrySchema),
  skipped: z.array(z.string()),
});
export type AddWhitelistEntriesResponseDto = z.infer<typeof addWhitelistEntriesResponseSchema>;

export const removeWhitelistEntryParamsSchema = z.object({
  id: z.uuid(),
  playerId: whitelistIdSchema,
});
export type RemoveWhitelistEntryParamsDto = z.infer<typeof removeWhitelistEntryParamsSchema>;

export const removeWhitelistEntryResponseSchema = z.object({
  removed: z.literal(true),
  playerId: z.string().min(1),
});
export type RemoveWhitelistEntryResponseDto = z.infer<typeof removeWhitelistEntryResponseSchema>;
