import type { QueryClient } from '@tanstack/react-query';

import {
  type ServerTelemetryDto,
  serverTelemetryEventSchema,
  TELEMETRY_MAX_SAMPLES,
} from '@aegis/api-contracts';

import { serverQueryKeys } from '../server/server.queries';

/**
 * Applies `server.telemetry` (DSM-00179): appends the sample to the loaded telemetry of that
 * server, keeping the latest ones. A cache that was never loaded is left to its first fetch, a
 * sample that is not newer than the last one is dropped, and invalid payloads are ignored.
 */
export function applyServerTelemetry(queryClient: QueryClient, data: unknown): void {
  const parsed = serverTelemetryEventSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }
  const { serverId, sample } = parsed.data;
  queryClient.setQueryData<ServerTelemetryDto>(serverQueryKeys.telemetry(serverId), old => {
    if (!old) return old;
    const last = old.samples.at(-1);
    if (last && last.at >= sample.at) return old;
    return { samples: [...old.samples, sample].slice(-TELEMETRY_MAX_SAMPLES) };
  });
}
