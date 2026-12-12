import { z } from 'zod';

/** How many samples the server keeps per server, and so the most `GET .../telemetry` returns. */
export const TELEMETRY_MAX_SAMPLES = 120;

const nonNegative = z.number().nonnegative();

/**
 * One reading of the game server process and of the machine it runs on (DSM-00177, DSM-00178).
 * A CPU percentage needs two readings, so it is `null` in the first sample of a run.
 */
export const serverTelemetrySampleSchema = z.object({
  at: z.iso.datetime(),
  /** `null` while the server's process is not running; the host readings are always there. */
  process: z
    .object({
      /** Share of the whole machine's CPU (all cores), 0-100. */
      cpuPercent: nonNegative.nullable(),
      /** Resident memory. */
      memoryBytes: z.number().int().nonnegative(),
    })
    .nullable(),
  host: z.object({
    /** Share of the whole machine's CPU (all cores), 0-100. */
    cpuPercent: nonNegative.nullable(),
    memoryTotalBytes: z.number().int().nonnegative(),
    memoryUsedBytes: z.number().int().nonnegative(),
    /** The volume that holds the server install; `null` when it cannot be read. */
    diskFreeBytes: z.number().int().nonnegative().nullable(),
    diskTotalBytes: z.number().int().nonnegative().nullable(),
  }),
});
export type ServerTelemetrySampleDto = z.infer<typeof serverTelemetrySampleSchema>;

/** `GET /api/v1/servers/:id/telemetry`: the latest samples, oldest first; empty when none. */
export const serverTelemetrySchema = z.object({
  samples: z.array(serverTelemetrySampleSchema).max(TELEMETRY_MAX_SAMPLES),
});
export type ServerTelemetryDto = z.infer<typeof serverTelemetrySchema>;

/** SSE `server.telemetry` payload (DSM-00179): every new sample of a running server. */
export const SERVER_TELEMETRY_EVENT = 'server.telemetry';
export const serverTelemetryEventSchema = z.object({
  serverId: z.uuid(),
  sample: serverTelemetrySampleSchema,
});
export type ServerTelemetryEventDto = z.infer<typeof serverTelemetryEventSchema>;
