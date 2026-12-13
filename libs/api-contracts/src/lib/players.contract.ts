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

/**
 * `GET /api/v1/servers/:id/players`. An unavailable list is a normal answer, not an error, so the
 * page can poll it without error toasts.
 */
export const serverPlayersSchema = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(true),
    queriedAt: z.iso.datetime(),
    players: z.array(serverPlayerSchema),
  }),
  z.object({
    available: z.literal(false),
    reason: serverPlayersUnavailableReasonSchema,
  }),
]);
export type ServerPlayersDto = z.infer<typeof serverPlayersSchema>;
