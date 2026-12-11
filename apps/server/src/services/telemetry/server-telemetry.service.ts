import {
  SERVER_TELEMETRY_EVENT,
  type ServerTelemetryDto,
  type ServerTelemetryEventDto,
  type ServerTelemetrySampleDto,
  TELEMETRY_MAX_SAMPLES,
} from '@aegis/api-contracts';
import type { ProcessUsage } from '@aegis/platform';

import { type CpuTimes, type HostProbe, nodeHostProbe } from './host-probe';

/** A running game server process to sample. */
export interface TelemetryTarget {
  id: string;
  pid: number;
  installPath: string;
}

export interface TelemetryLogger {
  warn(details: object, message: string): void;
}

export interface ServerTelemetryServiceOptions {
  /** Reads CPU time and memory of one process (`ProcessManager.readUsage`). */
  readUsage: (pid: number) => Promise<ProcessUsage | null>;
  /** The servers whose process is up right now. */
  listActive: () => TelemetryTarget[];
  /** Event sink, e.g. the SSE hub (`server.telemetry`). */
  broadcast?: (event: string, data: ServerTelemetryEventDto) => void;
  host?: HostProbe;
  logger?: TelemetryLogger;
  now?: () => number;
  /** @default 5000 */
  intervalMs?: number;
}

export const DEFAULT_TELEMETRY_INTERVAL_MS = 5000;

interface Reading {
  pid: number;
  cpuSeconds: number;
  at: number;
}

const toPercent = (value: number): number => Math.min(Math.max(value, 0), 100);

/**
 * Samples the CPU and memory of every running game server and of the host at a fixed interval
 * (DSM-00177, DSM-00178), keeps the latest samples in memory and pushes each one as an SSE event
 * (DSM-00179). It asks which servers are up on every round, so it needs no hook into the lifecycle
 * and also covers a server DSM found running at boot. A server that is gone loses its samples.
 */
export class ServerTelemetryService {
  private readonly host: HostProbe;
  private readonly now: () => number;
  private readonly intervalMs: number;
  private readonly samples = new Map<string, ServerTelemetrySampleDto[]>();
  private readonly lastReading = new Map<string, Reading>();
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
    const targets = this.options.listActive();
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
    let usage: ProcessUsage | null;
    try {
      usage = await this.options.readUsage(target.pid);
    } catch (error) {
      // One failed reading is a gap in the chart, not a reason to stop sampling.
      this.options.logger?.warn({ serverId: target.id, error }, 'Failed to sample the server');
      return;
    }
    if (!usage) return;

    // Stamped right after the read, so a slow PowerShell call does not skew the CPU share.
    const at = this.now();
    let previous = this.lastReading.get(target.id);
    if (previous && previous.pid !== target.pid) {
      // A new process under the same server (stop and start between two rounds): a new run.
      this.samples.delete(target.id);
      previous = undefined;
    }
    this.lastReading.set(target.id, { pid: target.pid, cpuSeconds: usage.cpuSeconds, at });
    const elapsedSec = previous ? (at - previous.at) / 1000 : 0;
    const processCpu =
      previous && elapsedSec > 0
        ? toPercent(
            ((usage.cpuSeconds - previous.cpuSeconds) / (elapsedSec * this.host.cpuCount())) * 100,
          )
        : null;

    const memory = this.host.memory();
    const disk = await this.host.disk(target.installPath);
    const sample: ServerTelemetrySampleDto = {
      at: new Date(at).toISOString(),
      process: { cpuPercent: processCpu, memoryBytes: Math.round(usage.memoryBytes) },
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
