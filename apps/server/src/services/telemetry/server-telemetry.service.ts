import {
  SERVER_TELEMETRY_EVENT,
  type ServerTelemetryDto,
  type ServerTelemetryEventDto,
  type ServerTelemetrySampleDto,
  TELEMETRY_MAX_SAMPLES,
} from '@aegis/api-contracts';
import type { ProcessUsage } from '@aegis/platform';

import { type CpuTimes, type HostProbe, nodeHostProbe } from './host-probe';

/** A server to sample; `pid` is its process while it is up, `null` while it is stopped. */
export interface TelemetryTarget {
  id: string;
  pid: number | null;
  installPath: string;
}

export interface TelemetryLogger {
  warn(details: object, message: string): void;
}

export interface ServerTelemetryServiceOptions {
  /** Reads CPU time and memory of one process (`ProcessManager.readUsage`). */
  readUsage: (pid: number) => Promise<ProcessUsage | null>;
  /** Every server, with its process id while the process is up. */
  listServers: () => TelemetryTarget[];
  /** Event sink, e.g. the SSE hub (`server.telemetry`). */
  broadcast?: (event: string, data: ServerTelemetryEventDto) => void;
  host?: HostProbe;
  logger?: TelemetryLogger;
  now?: () => number;
  /** @default 5000 */
  intervalMs?: number;
}

export const DEFAULT_TELEMETRY_INTERVAL_MS = 5000;

const DISK_TIMEOUT_MS = 2000;

interface Reading {
  pid: number;
  cpuSeconds: number;
  at: number;
}

const toPercent = (value: number): number => Math.min(Math.max(value, 0), 100);

/**
 * Samples the host, and the game server process while it is up, at a fixed interval (DSM-00177,
 * DSM-00178), keeps the latest samples in memory and pushes each one as an SSE event (DSM-00179).
 * Every server gets a sample on every round: while its process is down the sample has no process
 * reading, so the host numbers stay live. It asks the database on every round, so it needs no hook
 * into the lifecycle and also covers a server DSM found running at boot. A deleted server loses its
 * samples.
 */
export class ServerTelemetryService {
  private readonly host: HostProbe;
  private readonly now: () => number;
  private readonly intervalMs: number;
  private readonly samples = new Map<string, ServerTelemetrySampleDto[]>();
  private readonly lastReading = new Map<string, Reading>();
  private readonly diskProbes = new Set<string>();
  private lastCpu: CpuTimes | null = null;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(private readonly options: ServerTelemetryServiceOptions) {
    this.host = options.host ?? nodeHostProbe;
    this.now = options.now ?? Date.now;
    this.intervalMs = options.intervalMs ?? DEFAULT_TELEMETRY_INTERVAL_MS;
  }

  start(): void {
    if (this.timer || this.closed) return;
    this.schedule();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  get(serverId: string): ServerTelemetryDto {
    return { samples: [...(this.samples.get(serverId) ?? [])] };
  }

  /** One sampling round; the timer calls it, and tests call it directly. */
  async sampleOnce(): Promise<void> {
    const targets = this.options.listServers();
    const alive = new Set(targets.map(target => target.id));
    for (const id of [...this.samples.keys()]) {
      if (!alive.has(id)) this.samples.delete(id);
    }
    for (const id of [...this.lastReading.keys()]) {
      if (!alive.has(id)) this.lastReading.delete(id);
    }
    if (targets.length === 0) {
      this.lastCpu = null;
      return;
    }

    const hostCpu = this.readHostCpu();
    for (const target of targets) {
      await this.sampleTarget(target, hostCpu);
    }
  }

  private schedule(): void {
    // A timeout chain, not an interval: a slow PowerShell call never overlaps the next round.
    this.timer = setTimeout(() => {
      void this.sampleOnce()
        .catch((error: unknown) => {
          this.options.logger?.warn({ error }, 'Telemetry sampling round failed');
        })
        .finally(() => {
          if (!this.closed) this.schedule();
        });
    }, this.intervalMs);
    this.timer.unref();
  }

  private async sampleTarget(target: TelemetryTarget, hostCpu: number | null): Promise<void> {
    let usage: ProcessUsage | null = null;
    if (target.pid !== null) {
      try {
        usage = await this.options.readUsage(target.pid);
      } catch (error) {
        // A failed reading gives a sample without process numbers; the host numbers stay live.
        this.options.logger?.warn({ serverId: target.id, error }, 'Failed to sample the server');
      }
    }

    // Stamped right after the read, so a slow PowerShell call does not skew the CPU share.
    const at = this.now();
    const processReading =
      target.pid !== null && usage ? this.readProcess(target.id, target.pid, usage, at) : null;
    if (!processReading) this.lastReading.delete(target.id);

    const memory = this.host.memory();
    const disk = await this.readDisk(target.installPath);
    const sample: ServerTelemetrySampleDto = {
      at: new Date(at).toISOString(),
      process: processReading,
      host: {
        cpuPercent: hostCpu,
        memoryTotalBytes: memory.total,
        memoryUsedBytes: Math.max(memory.total - memory.free, 0),
        diskFreeBytes: disk?.free ?? null,
        diskTotalBytes: disk?.total ?? null,
      },
    };

    const list = this.samples.get(target.id) ?? [];
    list.push(sample);
    if (list.length > TELEMETRY_MAX_SAMPLES) list.shift();
    this.samples.set(target.id, list);
    this.options.broadcast?.(SERVER_TELEMETRY_EVENT, { serverId: target.id, sample });
  }

  /** Disk space, or `null` when unreadable or silent for `DISK_TIMEOUT_MS` (e.g. a dead network path). */
  private async readDisk(path: string): Promise<Awaited<ReturnType<HostProbe['disk']>>> {
    // A stuck statfs cannot be cancelled: do not start another for the path until it settles.
    if (this.diskProbes.has(path)) return null;
    this.diskProbes.add(path);
    const probe = this.host.disk(path);
    const release = (): void => {
      this.diskProbes.delete(path);
    };
    probe.then(release, release);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), DISK_TIMEOUT_MS);
    });
    try {
      return await Promise.race([probe, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** CPU share (from the last reading of the same process) and memory of one process. */
  private readProcess(
    serverId: string,
    pid: number,
    usage: ProcessUsage,
    at: number,
  ): ServerTelemetrySampleDto['process'] {
    const last = this.lastReading.get(serverId);
    // A new process under the same server (a stop and start between two rounds) has no baseline.
    const previous = last?.pid === pid ? last : undefined;
    this.lastReading.set(serverId, { pid, cpuSeconds: usage.cpuSeconds, at });
    const elapsedSec = previous ? (at - previous.at) / 1000 : 0;
    const cpuPercent =
      previous && elapsedSec > 0
        ? toPercent(
            ((usage.cpuSeconds - previous.cpuSeconds) / (elapsedSec * this.host.cpuCount())) * 100,
          )
        : null;
    return { cpuPercent, memoryBytes: Math.round(usage.memoryBytes) };
  }

  /** Busy share of the whole machine since the last round; `null` on the first round. */
  private readHostCpu(): number | null {
    const current = this.host.cpuTimes();
    const previous = this.lastCpu;
    this.lastCpu = current;
    if (!previous) return null;
    const total = current.total - previous.total;
    if (total <= 0) return null;
    return toPercent((1 - (current.idle - previous.idle) / total) * 100);
  }
}
