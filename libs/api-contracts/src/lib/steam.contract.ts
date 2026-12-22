import { z } from 'zod';

import { safePathSchema } from './server.contract';

export const STEAM_APP_IDS = {
  DAYZ_SERVER_STABLE: 223350,
  DAYZ_SERVER_EXPERIMENTAL: 1042420,
  DAYZ_WORKSHOP: 221100,
} as const;

export const STEAM_AUTH_MODES = ['anonymous', 'account'] as const;
export const steamAuthModeSchema = z.enum(STEAM_AUTH_MODES);
export type SteamAuthMode = z.infer<typeof steamAuthModeSchema>;

export const STEAM_SESSION_STATUSES = [
  'UNAUTHENTICATED',
  'AUTHENTICATED',
  'CHALLENGE_REQUIRED',
  'EXPIRED',
] as const;
export const steamSessionStatusSchema = z.enum(STEAM_SESSION_STATUSES);
export type SteamSessionStatus = z.infer<typeof steamSessionStatusSchema>;

export const storageCapacitySchema = z.object({
  totalBytes: z.number().nonnegative(),
  freeBytes: z.number().nonnegative(),
});
export type StorageCapacity = z.infer<typeof storageCapacitySchema>;

export const storageStatsSchema = z.object({
  workshop: storageCapacitySchema.optional(),
  meta: storageCapacitySchema.optional(),
});
export type StorageStats = z.infer<typeof storageStatsSchema>;

export const steamSettingsSchema = z.object({
  id: z.string(),
  steamCmdPath: safePathSchema.nullable(),
  steamWorkshopPath: safePathSchema.nullable(),
  steamMetaPath: safePathSchema.nullable(),
  authMode: steamAuthModeSchema,
  steamUsername: z.string().nullable().optional(),
  hasPassword: z.boolean(),
  gameServerAppId: z.number().int().positive('Game server App ID must be a positive integer'),
  workshopAppId: z.number().int().positive('Workshop App ID must be a positive integer'),
  branch: z.string().regex(/^[a-zA-Z0-9._-]+$/, 'Branch name contains invalid characters'),
  hasBranchPassword: z.boolean(),
  hasSteamWebApiKey: z.boolean(),
  sessionStatus: steamSessionStatusSchema,
  storageStats: storageStatsSchema.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SteamSettingsDto = z.infer<typeof steamSettingsSchema>;

/** Every control character (C0, DEL, C1 such as NEL) and the Unicode line and paragraph separators. */
const CONTROL_CHAR_REGEX = /[\p{Cc}\u2028\u2029]/u;
const STEAM_SECRET_MAX_LENGTH = 128;

/** SteamCMD reads every argument that starts with '+' as a command, so such a username would run as one. */
const startsWithCommand = (username: string) => username.startsWith('+');
const hasControlChar = (value: string) => CONTROL_CHAR_REGEX.test(value);

/** True when the username is safe to pass to SteamCMD as the `+login` argument. */
export function isSafeSteamUsername(username: string): boolean {
  return !startsWithCommand(username) && !hasControlChar(username);
}

/** True when the value is safe as a SteamCMD argv entry (`-beta`, `-betapassword`): no leading `+` or `-`, no whitespace or control characters. */
export function isSafeSteamArg(value: string): boolean {
  return !/^[+-]/.test(value) && !/\s/u.test(value) && !hasControlChar(value);
}

/** SteamCMD reads a secret as one stdin line: a line break would split it and a NUL would cut it. */
const steamSecretSchema = (label: string) =>
  z
    .string()
    .max(STEAM_SECRET_MAX_LENGTH, `${label} can be at most ${STEAM_SECRET_MAX_LENGTH} characters.`)
    .refine(value => !/[\r\n]/.test(value), {
      error: `${label} cannot contain a line break.`,
    })
    .refine(value => !value.includes('\0'), {
      error: `${label} cannot contain a NUL character.`,
    });

/** Stored and spawned paths are trimmed, so the file started is the file checked. */
const trimmedPathSchema = z.string().trim().pipe(safePathSchema);

export const updateSteamSettingsSchema = z.object({
  steamCmdPath: trimmedPathSchema.nullable().optional(),
  steamWorkshopPath: trimmedPathSchema.nullable().optional(),
  steamMetaPath: trimmedPathSchema.nullable().optional(),
  authMode: steamAuthModeSchema.optional(),
  steamUsername: z
    .string()
    .refine(value => !startsWithCommand(value), {
      error: 'The username cannot start with a plus sign.',
    })
    .refine(value => !hasControlChar(value), {
      error: 'The username cannot contain a line break or a control character.',
    })
    .nullable()
    .optional(),
  steamPassword: steamSecretSchema('The password').optional(),
  gameServerAppId: z
    .number()
    .int()
    .positive('Game server App ID must be a positive integer')
    .optional(),
  workshopAppId: z.number().int().positive('Workshop App ID must be a positive integer').optional(),
  branch: z
    .string()
    .regex(/^[a-zA-Z0-9._-]+$/, 'Branch name contains invalid characters')
    .refine(value => !/^[+-]/.test(value), {
      error: 'The branch name cannot start with a plus or minus sign.',
    })
    .optional(),
  branchPassword: z
    .string()
    .trim()
    .pipe(
      steamSecretSchema('The branch password').refine(isSafeSteamArg, {
        error:
          'The branch password cannot start with a plus or minus sign or contain whitespace or control characters.',
      }),
    )
    .nullable()
    .optional(),
  steamWebApiKey: z.string().max(128).nullable().optional(),
});
export type UpdateSteamSettingsDto = z.infer<typeof updateSteamSettingsSchema>;

export const STEAM_CHALLENGE_TYPES = ['OTP_CODE', 'MOBILE_PUSH'] as const;
/** How long a Steam Guard challenge waits for a code. */
export const STEAM_GUARD_TIMEOUT_SECONDS = 90;

const GIB = 1024 ** 3;

/** Free space on a Steam volume: below the minimum the path is refused, below danger and warning the UI flags it. */
export const STEAM_STORAGE_MIN_FREE_BYTES = GIB;
export const STEAM_STORAGE_DANGER_FREE_BYTES = 10 * GIB;
export const STEAM_STORAGE_WARNING_FREE_BYTES = 20 * GIB;

export const steamChallengeTypeSchema = z.enum(STEAM_CHALLENGE_TYPES);
export type SteamChallengeType = z.infer<typeof steamChallengeTypeSchema>;

/** SSE `steam.auth.status`: the Steam session status changed; payload `{ status }`. */
export const STEAM_AUTH_STATUS_EVENT = 'steam.auth.status';
/** SSE `steam.auth.challenge`: Steam Guard asks for a code or a mobile confirmation. */
export const STEAM_AUTH_CHALLENGE_EVENT = 'steam.auth.challenge';
/** SSE `steam.auth.challenge.expired`: the open challenge timed out; payload `{ challengeId }`. */
export const STEAM_AUTH_CHALLENGE_EXPIRED_EVENT = 'steam.auth.challenge.expired';
/** SSE `steam.auth.failed`: the Steam sign-in failed. */
export const STEAM_AUTH_FAILED_EVENT = 'steam.auth.failed';

export const steamChallengeEventSchema = z.object({
  challengeId: z.uuid(),
  type: steamChallengeTypeSchema,
  timeoutSeconds: z.number().default(STEAM_GUARD_TIMEOUT_SECONDS),
  createdAt: z.iso.datetime(),
});
export type SteamChallengeEventDto = z.infer<typeof steamChallengeEventSchema>;

export const STEAM_SIGNIN_FAILURE_CODES = [
  'STEAM_PASSWORD_REJECTED',
  'STEAM_LOGIN_FAILED',
] as const;
export const steamSignInFailureCodeSchema = z.enum(STEAM_SIGNIN_FAILURE_CODES);
export type SteamSignInFailureCode = z.infer<typeof steamSignInFailureCodeSchema>;

export const steamAuthFailedEventSchema = z.object({
  code: steamSignInFailureCodeSchema,
  reason: z.string().max(200).optional(),
});
export type SteamAuthFailedEventDto = z.infer<typeof steamAuthFailedEventSchema>;

export const steamChallengeResponseSchema = z.object({
  challengeId: z.uuid(),
  code: z.string().regex(/^[A-Z0-9]{5}$/, 'Must be 5 uppercase alphanumeric characters'),
});
export type SteamChallengeResponseDto = z.infer<typeof steamChallengeResponseSchema>;

export const steamChallengeAbortSchema = z.object({
  challengeId: z.uuid(),
});
export type SteamChallengeAbortDto = z.infer<typeof steamChallengeAbortSchema>;

export const steamDiagnosticsResultSchema = z.object({
  success: z.boolean(),
  steamCmdValid: z.boolean(),
  steamCmdVersion: z.string().optional(),
  workshopPathWritable: z.boolean(),
  workshopFreeBytes: z.number().nullable(),
  metaPathWritable: z.boolean(),
  metaFreeBytes: z.number().nullable(),
  connectionSuccess: z.boolean().nullable(),
  latencyMs: z.number().optional(),
  logs: z.array(z.string()),
  timestamp: z.iso.datetime(),
});
export type SteamDiagnosticsResultDto = z.infer<typeof steamDiagnosticsResultSchema>;

export const STEAMCMD_HEALTH_STATUSES = [
  'ready',
  'not_configured',
  'not_found',
  'not_executable',
] as const;
export const steamCmdHealthStatusSchema = z.enum(STEAMCMD_HEALTH_STATUSES);
export type SteamCmdHealthStatus = z.infer<typeof steamCmdHealthStatusSchema>;

export const steamCmdHealthSchema = z.object({
  status: steamCmdHealthStatusSchema,
  configuredPath: z.string().nullable(),
  resolvedPath: z.string().nullable(),
  workshopPathConfigured: z.boolean(),
  reason: z.string().nullable(),
  checkedAt: z.iso.datetime(),
});
export type SteamCmdHealthDto = z.infer<typeof steamCmdHealthSchema>;

export const STEAMCMD_CANDIDATE_SOURCES = ['managed', 'path', 'default', 'steam_library'] as const;
export const steamCmdCandidateSourceSchema = z.enum(STEAMCMD_CANDIDATE_SOURCES);
export type SteamCmdCandidateSource = z.infer<typeof steamCmdCandidateSourceSchema>;

export const steamCmdCandidateSchema = z.object({
  path: z.string().min(1),
  source: steamCmdCandidateSourceSchema,
  executable: z.boolean(),
});
export type SteamCmdCandidateDto = z.infer<typeof steamCmdCandidateSchema>;

export const steamCmdDetectResponseSchema = z.object({
  candidates: z.array(steamCmdCandidateSchema),
});
export type SteamCmdDetectResponseDto = z.infer<typeof steamCmdDetectResponseSchema>;

export const steamCmdInstallResultSchema = z.object({
  success: z.boolean(),
  installedPath: z.string().min(1),
  health: steamCmdHealthSchema,
});
export type SteamCmdInstallResultDto = z.infer<typeof steamCmdInstallResultSchema>;
