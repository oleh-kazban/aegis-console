import { statfs } from 'node:fs/promises';
import os from 'node:os';

export interface CpuTimes {
  /** Time the cores spent idle, in the unit `os.cpus()` reports. */
  idle: number;
  total: number;
}

/** What the telemetry service reads from the machine; injected so tests need no real host. */
export interface HostProbe {
  cpuCount(): number;
  cpuTimes(): CpuTimes;
  memory(): { total: number; free: number };
  /** Space of the volume that holds `path`, or `null` when it cannot be read. */
  disk(path: string): Promise<{ free: number; total: number } | null>;
}

export const nodeHostProbe: HostProbe = {
  cpuCount: () => Math.max(os.cpus().length, 1),
  cpuTimes: () => {
    let idle = 0;
    let total = 0;
    for (const { times } of os.cpus()) {
      idle += times.idle;
      total += times.user + times.nice + times.sys + times.idle + times.irq;
    }
    return { idle, total };
  },
  memory: () => ({ total: os.totalmem(), free: os.freemem() }),
  disk: async path => {
    try {
      const stats = await statfs(path);
      return { free: stats.bavail * stats.bsize, total: stats.blocks * stats.bsize };
    } catch {
      return null;
    }
  },
};
