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
  const diskProbe = vi.fn(
    async (_path: string): Promise<{ free: number; total: number } | null> => disk,
  );
  const broadcast = vi.fn();
  const logger = { warn: vi.fn() };
  const host: HostProbe = {
    cpuCount: () => options.cores ?? 4,
    cpuTimes: () => cpu,
    memory: () => ({ total: 32_000, free: 12_000 }),
    disk: diskProbe,
  };
  const service = new ServerTelemetryService({
    readUsage,
    listServers: () => targets,
    broadcast,
    host,
    logger,
    now: () => clock,
    intervalMs: 5000,
  });
  return {
    service,
    readUsage,
    diskProbe,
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
    expect(second.process?.cpuPercent).toBe(100);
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

  it('keeps sampling the host while the process is down, with no process reading', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.advance(5000);
    t.setTargets([{ ...TARGET, pid: null }]);
    await t.service.sampleOnce();

    const [running, stopped] = t.service.get(TARGET.id).samples;
    expect(running.process).not.toBeNull();
    expect(stopped.process).toBeNull();
    expect(stopped.host.memoryTotalBytes).toBe(32_000);
    expect(t.readUsage).toHaveBeenCalledTimes(1);
    expect(t.broadcast).toHaveBeenCalledTimes(2);
  });

  it('gives a process that starts again no CPU share from the earlier run', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.setTargets([{ ...TARGET, pid: null }]);
    t.advance(5000);
    await t.service.sampleOnce();

    t.setTargets([TARGET]);
    t.advance(5000);
    await t.service.sampleOnce();
    expect(t.service.get(TARGET.id).samples.at(-1)?.process?.cpuPercent).toBeNull();
  });

  it('gives a new process id no CPU share from the old one, and keeps the history', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.advance(5000);
    t.setTargets([{ ...TARGET, pid: 2000 }]);
    t.setUsage({ cpuSeconds: 0.5, memoryBytes: 1 });
    await t.service.sampleOnce();

    const { samples } = t.service.get(TARGET.id);
    expect(samples).toHaveLength(2);
    expect(samples[1].process?.cpuPercent).toBeNull();
  });

  it('drops the samples of a deleted server and samples nothing when there is none', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.setTargets([]);
    await t.service.sampleOnce();
    expect(t.service.get(TARGET.id).samples).toEqual([]);
    expect(t.broadcast).toHaveBeenCalledTimes(1);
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

  it('reports a vanished process and a failed reading as no process reading, with host numbers', async () => {
    const t = setup({ targets: [TARGET, { ...TARGET, id: 'srv-2', pid: 2000 }] });
    t.readUsage.mockResolvedValueOnce(null);
    t.readUsage.mockRejectedValueOnce(new Error('powershell failed'));
    await t.service.sampleOnce();

    for (const id of ['srv-1', 'srv-2']) {
      const { samples } = t.service.get(id);
      expect(samples).toHaveLength(1);
      expect(samples[0].process).toBeNull();
      expect(samples[0].host.memoryTotalBytes).toBe(32_000);
      expect(samples[0].host.diskTotalBytes).toBe(500);
    }
    expect(t.logger.warn).toHaveBeenCalledTimes(1);
    expect(t.broadcast).toHaveBeenCalledTimes(2);
  });

  it('gives a process that follows a failed reading no CPU share from before it', async () => {
    const t = setup();
    await t.service.sampleOnce();
    t.readUsage.mockRejectedValueOnce(new Error('powershell failed'));
    t.advance(5000);
    await t.service.sampleOnce();
    t.advance(5000);
    await t.service.sampleOnce();
    expect(t.service.get(TARGET.id).samples.at(-1)?.process?.cpuPercent).toBeNull();
  });

  it('gives null disk numbers after 2 s of silence, without stalling other servers or leaking a timer', async () => {
    vi.useFakeTimers();
    const t = setup({
      targets: [TARGET, { ...TARGET, id: 'srv-2', pid: 2000, installPath: '/opt/other' }],
    });
    const hanging = new Promise<never>(() => undefined);
    t.diskProbe.mockReturnValueOnce(hanging).mockResolvedValue({ free: 1, total: 2 });
    const round = t.service.sampleOnce();
    await vi.advanceTimersByTimeAsync(1999);
    expect(t.service.get('srv-1').samples).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await round;

    const first = t.service.get('srv-1').samples[0];
    expect(first.host.diskFreeBytes).toBeNull();
    expect(first.host.diskTotalBytes).toBeNull();
    expect(first.host.memoryTotalBytes).toBe(32_000);
    expect(t.service.get('srv-2').samples[0].host.diskTotalBytes).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('in-flight disk probe', () => {
    async function hangRound(t: ReturnType<typeof setup>) {
      const round = t.service.sampleOnce();
      await vi.advanceTimersByTimeAsync(2000);
      await round;
    }

    it('starts no second probe for a path whose earlier probe is still pending', async () => {
      vi.useFakeTimers();
      const t = setup();
      t.diskProbe.mockReturnValueOnce(new Promise<never>(() => undefined));
      await hangRound(t);
      expect(t.diskProbe).toHaveBeenCalledTimes(1);

      t.advance(5000);
      await t.service.sampleOnce();

      expect(t.diskProbe).toHaveBeenCalledTimes(1);
      const second = t.service.get(TARGET.id).samples[1];
      expect(second.host.diskFreeBytes).toBeNull();
      expect(second.host.diskTotalBytes).toBeNull();
      expect(second.host.memoryTotalBytes).toBe(32_000);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('gives servers sharing a path with a pending probe null disk numbers without new calls', async () => {
      vi.useFakeTimers();
      const t = setup({ targets: [TARGET, { ...TARGET, id: 'srv-2', pid: 2000 }] });
      t.diskProbe.mockReturnValueOnce(new Promise<never>(() => undefined));
      await hangRound(t);

      expect(t.diskProbe).toHaveBeenCalledTimes(1);
      expect(t.service.get('srv-2').samples[0].host.diskTotalBytes).toBeNull();
    });

    it('probes the path again on the next round after the earlier probe resolves', async () => {
      vi.useFakeTimers();
      const t = setup();
      const hold: { resolve?: (v: { free: number; total: number }) => void } = {};
      t.diskProbe.mockReturnValueOnce(
        new Promise(r => {
          hold.resolve = r;
        }),
      );
      await hangRound(t);
      hold.resolve?.({ free: 1, total: 2 });
      await vi.advanceTimersByTimeAsync(0);

      t.advance(5000);
      await t.service.sampleOnce();

      expect(t.diskProbe).toHaveBeenCalledTimes(2);
      expect(t.service.get(TARGET.id).samples[1].host.diskTotalBytes).toBe(500);
    });

    it('probes the path again after the earlier probe rejects late, with no unhandled rejection', async () => {
      vi.useFakeTimers();
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      try {
        const t = setup();
        const hold: { reject?: (e: Error) => void } = {};
        t.diskProbe.mockReturnValueOnce(
          new Promise((_, r) => {
            hold.reject = r;
          }),
        );
        await hangRound(t);
        hold.reject?.(new Error('statfs failed'));
        await vi.advanceTimersByTimeAsync(10);

        t.advance(5000);
        await t.service.sampleOnce();

        expect(unhandled).not.toHaveBeenCalled();
        expect(t.diskProbe).toHaveBeenCalledTimes(2);
        expect(t.service.get(TARGET.id).samples[1].host.diskTotalBytes).toBe(500);
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });

    it('probes a path that answers normally on every round', async () => {
      const t = setup();
      await t.service.sampleOnce();
      t.advance(5000);
      await t.service.sampleOnce();
      expect(t.diskProbe).toHaveBeenCalledTimes(2);
    });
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
