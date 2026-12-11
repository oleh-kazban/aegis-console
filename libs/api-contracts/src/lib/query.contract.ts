import { z } from 'zod';

/** Why a server's live query info is not available (DSM-00190). */
export const SERVER_QUERY_UNAVAILABLE_REASON = {
  NOT_RUNNING: 'not-running',
  TIMEOUT: 'timeout',
  UNREACHABLE: 'unreachable',
  BAD_RESPONSE: 'bad-response',
} as const;

export const serverQueryUnavailableReasonSchema = z.enum([
  SERVER_QUERY_UNAVAILABLE_REASON.NOT_RUNNING,
  SERVER_QUERY_UNAVAILABLE_REASON.TIMEOUT,
  SERVER_QUERY_UNAVAILABLE_REASON.UNREACHABLE,
  SERVER_QUERY_UNAVAILABLE_REASON.BAD_RESPONSE,
]);
export type ServerQueryUnavailableReason = z.infer<typeof serverQueryUnavailableReasonSchema>;

/** What the game server reports about itself over the Steam A2S_INFO query. */
export const serverQueryInfoSchema = z.object({
  name: z.string(),
  map: z.string(),
  players: z.number().int().nonnegative(),
  maxPlayers: z.number().int().nonnegative(),
  bots: z.number().int().nonnegative(),
  version: z.string(),
  passwordProtected: z.boolean(),
  vac: z.boolean(),
  keywords: z.string(),
  /** Round trip of the query itself, in milliseconds. */
  rttMs: z.number().nonnegative(),
});
export type ServerQueryInfoDto = z.infer<typeof serverQueryInfoSchema>;

/**
 * `GET /api/v1/servers/:id/query`. An unreachable server is a normal answer, not an error, so
 * a dashboard can poll it without error toasts.
 */
export const serverQuerySchema = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(true),
    info: serverQueryInfoSchema,
    /** When the answer was fetched; the answer may be a few seconds old (cached). */
    queriedAt: z.iso.datetime(),
  }),
  z.object({
    available: z.literal(false),
    reason: serverQueryUnavailableReasonSchema,
  }),
]);
export type ServerQueryDto = z.infer<typeof serverQuerySchema>;
