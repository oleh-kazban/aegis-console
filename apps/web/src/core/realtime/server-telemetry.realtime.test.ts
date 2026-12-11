import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { type ServerTelemetrySampleDto, TELEMETRY_MAX_SAMPLES } from '@aegis/api-contracts';

import { serverQueryKeys } from '../server/server.queries';

import { applyServerTelemetry } from './server-telemetry.realtime';

const ID = '22222222-2222-4222-8222-222222222222';

const sampleAt = (seconds: number): ServerTelemetrySampleDto => ({
  at: new Date(Date.UTC(2026, 11, 12, 10, 0, seconds)).toISOString(),
  process: { cpuPercent: 5, memoryBytes: 1_000 },
  host: {
    cpuPercent: 10,
    memoryTotalBytes: 4_000,
    memoryUsedBytes: 2_000,
    diskFreeBytes: null,
    diskTotalBytes: null,
  },
});

const read = (queryClient: QueryClient) =>
  queryClient.getQueryData<{ samples: ServerTelemetrySampleDto[] }>(serverQueryKeys.telemetry(ID));

describe('applyServerTelemetry', () => {
  it('appends a newer sample to the loaded telemetry', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(serverQueryKeys.telemetry(ID), { samples: [sampleAt(0)] });

    applyServerTelemetry(queryClient, { serverId: ID, sample: sampleAt(5) });

    expect(read(queryClient)?.samples).toEqual([sampleAt(0), sampleAt(5)]);
  });

  it('keeps only the latest samples', () => {
    const queryClient = new QueryClient();
    const full = Array.from({ length: TELEMETRY_MAX_SAMPLES }, (_, i) => sampleAt(i));
    queryClient.setQueryData(serverQueryKeys.telemetry(ID), { samples: full });

    applyServerTelemetry(queryClient, { serverId: ID, sample: sampleAt(TELEMETRY_MAX_SAMPLES) });

    const samples = read(queryClient)?.samples ?? [];
    expect(samples).toHaveLength(TELEMETRY_MAX_SAMPLES);
    expect(samples[0]).toEqual(sampleAt(1));
    expect(samples.at(-1)).toEqual(sampleAt(TELEMETRY_MAX_SAMPLES));
  });

  it('drops a sample that is not newer than the last one', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(serverQueryKeys.telemetry(ID), { samples: [sampleAt(5)] });

    applyServerTelemetry(queryClient, { serverId: ID, sample: sampleAt(5) });
    applyServerTelemetry(queryClient, { serverId: ID, sample: sampleAt(1) });

    expect(read(queryClient)?.samples).toEqual([sampleAt(5)]);
  });

  it('leaves a never-loaded cache alone and ignores an invalid payload', () => {
    const queryClient = new QueryClient();
    applyServerTelemetry(queryClient, { serverId: ID, sample: sampleAt(0) });
    expect(read(queryClient)).toBeUndefined();

    queryClient.setQueryData(serverQueryKeys.telemetry(ID), { samples: [] });
    applyServerTelemetry(queryClient, { serverId: ID, sample: { at: 'now' } });
    expect(read(queryClient)?.samples).toEqual([]);
  });
});
