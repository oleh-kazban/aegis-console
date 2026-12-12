import { describe, expect, it } from 'vitest';

import {
  serverTelemetryEventSchema,
  serverTelemetrySchema,
  TELEMETRY_MAX_SAMPLES,
} from './telemetry.contract';

const sample = {
  at: '2026-12-12T10:00:00.000Z',
  process: { cpuPercent: 12.5, memoryBytes: 4_000_000_000 },
  host: {
    cpuPercent: 30,
    memoryTotalBytes: 32_000_000_000,
    memoryUsedBytes: 20_000_000_000,
    diskFreeBytes: 150_000_000_000,
    diskTotalBytes: 500_000_000_000,
  },
};

describe('serverTelemetrySchema', () => {
  it('accepts a sample without a process reading (server stopped)', () => {
    const stopped = { ...sample, process: null };
    expect(serverTelemetrySchema.parse({ samples: [stopped] }).samples[0].process).toBeNull();
  });

  it('accepts samples, unknown CPU of a first sample and an unreadable disk', () => {
    const first = {
      ...sample,
      process: { ...sample.process, cpuPercent: null },
      host: { ...sample.host, cpuPercent: null, diskFreeBytes: null, diskTotalBytes: null },
    };
    expect(serverTelemetrySchema.parse({ samples: [first, sample] }).samples).toHaveLength(2);
    expect(serverTelemetrySchema.parse({ samples: [] })).toEqual({ samples: [] });
  });

  it.each([
    ['a negative memory', { ...sample, process: { cpuPercent: 1, memoryBytes: -1 } }],
    ['a missing host', { at: sample.at, process: sample.process }],
    ['a bad time', { ...sample, at: 'yesterday' }],
  ])('rejects %s', (_name, bad) => {
    expect(serverTelemetrySchema.safeParse({ samples: [bad] }).success).toBe(false);
  });

  it('rejects more samples than the server keeps', () => {
    const samples = Array.from({ length: TELEMETRY_MAX_SAMPLES + 1 }, () => sample);
    expect(serverTelemetrySchema.safeParse({ samples }).success).toBe(false);
  });
});

describe('serverTelemetryEventSchema', () => {
  it('needs a server id and a sample', () => {
    const serverId = '0b1f6f0e-6b1e-4b1e-8b1e-0b1f6f0e6b1e';
    expect(serverTelemetryEventSchema.safeParse({ serverId, sample }).success).toBe(true);
    expect(serverTelemetryEventSchema.safeParse({ serverId: 'x', sample }).success).toBe(false);
  });
});
