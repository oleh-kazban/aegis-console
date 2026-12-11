import { afterEach, describe, expect, it, vi } from 'vitest';

import { SERVER_TELEMETRY_EVENT, TELEMETRY_MAX_SAMPLES } from '@aegis/api-contracts';
import type { ProcessUsage } from '@aegis/platform';

import type { HostProbe } from './host-probe';
import { ServerTelemetryService, type TelemetryTarget } from './server-telemetry.service';

const TARGET: TelemetryTarget = { id: 'srv-1', pid: 1000, installPath: '/opt/dayz' };

function setup(options: { targets?: TelemetryTarget[]; cores?: number } = {}) {
  let clock = Date.parse('2026-12-12T10:00:00.000Z');
  let targets = options.targets ?? [TARGET];
  let usage: ProcessUsage | null = { cpuSeconds: 10, memoryBytes: 4_000_000_000 };
  let cpu = { idle: 1000, total: 2000 };
  let disk: { free: number; total: number } | null = { free: 150, total: 500 };
  const readUsage = vi.fn(async (_pid: number) => usage);
  const broadcast = vi.fn();
  const logger = { warn: vi.fn() };
  const host: HostProbe = {
    cpuCount: () => options.cores ?? 4,
    cpuTimes: () => cpu,
    memory: () => ({ total: 32_000, free: 12_000 }),
    disk: async () => disk,
  };
  const service = new ServerTelemetryService({
    readUsage,
    listActive: () => targets,
    broadcast,
    host,
    logger,
    now: () => clock,
    intervalMs: 5000,
  });
  return {
    service,
    readUsage,
    broadcast,
    logger,
    advance: (ms: number) => {
      clock += ms;
    },
    setUsage: (next: ProcessUsage | null) => {
      usage = next;
    },
    setCpu: (next: { idle: number; total: number }) => {
      cpu = next;
    },
    setTargets: (next: TelemetryTarget[]) => {
      targets = next;
    },
    setDisk: (next: { free: number; total: number } | null) => {
      disk = next;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ServerTelemetryService sampling', () => {
  it('reports memory at once and CPU from the second sample, normalised by core count', async () => {
    const t = setup({ cores: 4 });
    await t.service.sampleOnce();
    t.advance(5000);
    // 5 CPU-seconds in 5 s on a 4-core machine = 25 % of the whole machine.
    t.setUsage({ cpuSeconds: 15, memoryBytes: 5_000_000_000 });
    t.setCpu({ idle: 1750, total: 3000 });
    await t.service.sampleOnce();

    const [first, second] = t.service.get(TARGET.id).samples;
    expect(first.process).toEqual({ cpuPercent: null, memoryBytes: 4_000_000_000 });
    expect(first.host.cpuPercent).toBeNull();
    expect(second.process).toEqual({ cpuPercent: 25, memoryBytes: 5_000_000_000 });
    // Idle grew 750 of 1000 ticks: 25 % busy.
    expect(second.host).toEqual({
      cpuPercent: 25,
      memoryTotalBytes: 32_000,
      memoryUsedBytes: 20_000,
      diskFreeBytes: 150,
      diskTotalBytes: 500,
    });
    expect(second.at).toBe('2026-12-12T10:00:05.000Z');
  });

  it('keeps CPU within 0-100 and reports an unreadable disk as null', async () => {
    const t = setup({ cores: 1 });
    await t.service.sampleOnce();
    t.advance(1000);
    t.setUsage({ cpuSeconds: 50, memoryBytes: 1 });
    t.setDisk(null);
    await t.service.sampleOnce();

    const second = t.service.get(TARGET.id).samples[1];
    expect(second.process.cpuPercent).toBe(100);
    expect(second.host.diskFreeBytes).toBeNull();
    expect(second.host.diskTotalBytes).toBeNull();
    // The host CPU counters did not move, so there is no share to report.
    expect(second.host.cpuPercent).toBeNull();
  });

  it('broadcasts every sample as a server.telemetry event', async () => {
    const t = setup();
    await t.service.sampleOnce();
    expect(t.broadcast).toHaveBeenCalledWith(SERVER_TELEMETRY_EVENT, {
      serverId: TARGET.id,
      sample: t.service.get(TARGET.id).samples[0],
    });
  });

  it('keeps only the latest samples, oldest dropped first', async () => {
    const t = setup();
    for (let i = 0; i < TELEMETRY_MAX_SAMPLES + 3; i++) {
      t.advance(1000);
      await t.service.sampleOnce();
    }
    const { samples } = t.service.get(TARGET.id);
    expect(samples).toHaveLength(TELEMETRY_MAX_SAMPLES);
    expect(samples[0].at).toBe(new Date(Date.parse('2026-12-12T10:00:04.000Z')).toISOString());
  });

  it('returns a copy, so a caller cannot change the stored samples', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.service.get(TARGET.id).samples.pop();
    expect(t.service.get(TARGET.id).samples).toHaveLength(1);
  });

  it('drops the samples and the CPU baseline of a server that is gone', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.setTargets([]);
    await t.service.sampleOnce();
    expect(t.service.get(TARGET.id).samples).toEqual([]);

    // Started again: the first sample of the new run has no CPU share (no stale baseline).
    t.setTargets([TARGET]);
    t.advance(60_000);
    await t.service.sampleOnce();
    const [sample] = t.service.get(TARGET.id).samples;
    expect(sample.process.cpuPercent).toBeNull();
    expect(sample.host.cpuPercent).toBeNull();
  });

  it('starts a new run when the process id of a server changes between two rounds', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.advance(5000);
    t.setTargets([{ ...TARGET, pid: 2000 }]);
    t.setUsage({ cpuSeconds: 0.5, memoryBytes: 1 });
    await t.service.sampleOnce();

    const { samples } = t.service.get(TARGET.id);
    expect(samples).toHaveLength(1);
    expect(samples[0].process.cpuPercent).toBeNull();
  });

  it('stamps each sample when its reading arrives, not when the round began', async () => {
    const t = setup({ targets: [TARGET, { ...TARGET, id: 'srv-2', pid: 2000 }] });
    t.readUsage.mockImplementation(async () => {
      t.advance(300);
      return { cpuSeconds: 1, memoryBytes: 1 };
    });
    await t.service.sampleOnce();

    expect(t.service.get('srv-1').samples[0].at).toBe('2026-12-12T10:00:00.300Z');
    expect(t.service.get('srv-2').samples[0].at).toBe('2026-12-12T10:00:00.600Z');
  });

  it('skips a process that is gone and logs a failed reading without stopping', async () => {
    const t = setup({ targets: [TARGET, { ...TARGET, id: 'srv-2', pid: 2000 }] });
    t.readUsage.mockResolvedValueOnce(null);
    t.readUsage.mockRejectedValueOnce(new Error('powershell failed'));
    await t.service.sampleOnce();
    expect(t.service.get('srv-1').samples).toEqual([]);
    expect(t.service.get('srv-2').samples).toEqual([]);
    expect(t.logger.warn).toHaveBeenCalledTimes(1);

    await t.service.sampleOnce();
    expect(t.service.get('srv-1').samples).toHaveLength(1);
    expect(t.service.get('srv-2').samples).toHaveLength(1);
  });
});

describe('ServerTelemetryService timer', () => {
  it('samples every interval after start, never overlapping, and stops on close', async () => {
    vi.useFakeTimers();
    const t = setup();
    const spy = vi.spyOn(t.service, 'sampleOnce');
    t.service.start();
    t.service.start();

    await vi.advanceTimersByTimeAsync(5000);
    expect(spy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(spy).toHaveBeenCalledTimes(2);

    t.service.close();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(spy).toHaveBeenCalledTimes(2);
    t.service.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('logs a failed round and keeps going', async () => {
    vi.useFakeTimers();
    const t = setup();
    vi.spyOn(t.service, 'sampleOnce').mockRejectedValueOnce(new Error('db gone'));
    t.service.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.logger.warn).toHaveBeenCalledWith(
      { error: expect.any(Error) },
      'Telemetry sampling round failed',
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.readUsage).toHaveBeenCalledTimes(1);
    t.service.close();
  });
});
