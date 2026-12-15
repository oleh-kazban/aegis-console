import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';

import {
  detectLogSeverity,
  LOG_LINE_MAX_LENGTH,
  SERVER_LOG_ALERT_EVENT,
  type ServerLogAlertDto,
  type ServerLogKind,
} from '@aegis/api-contracts';

import { findNewestLogFile, LOG_KIND_CONFIG, statFile } from './server-log';
import { redactIncidentLine } from './server-log-incident';
import { matchDiagnosticLine } from './server-log-summary';

const MONITORED_KINDS: readonly ServerLogKind[] = ['rpt', 'script', 'crash'];
const NEWLINE = 0x0a;
const DEFAULT_INTERVAL_MS = 2_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const DEFAULT_STORM_WINDOW_MS = 10_000;
const DEFAULT_STORM_THRESHOLD = 50;
const DEFAULT_MAX_ALERTS_PER_SERVER = 50;
const MAX_BYTES_PER_POLL = 256 * 1024;

export interface MonitoredServerTarget {
  id: string;
  name: string;
  profilesDir: string | null;
}

export interface ServerLogMonitorOptions {
  listActiveServers: () => MonitoredServerTarget[];
  broadcast: (event: string, data: ServerLogAlertDto) => void;
  /** Called when a poll fails (for example a file replaced mid-read); polling continues. */
  onError?: (error: unknown) => void;
  intervalMs?: number;
  cooldownMs?: number;
  stormWindowMs?: number;
  stormThreshold?: number;
  maxAlertsPerServer?: number;
  now?: () => number;
}

interface FileWatchCursor {
  fileName: string;
  filePath: string;
  offset: number;
  pending: Buffer;
}

function cutLine(line: string): string {
  const text = line.endsWith('\r') ? line.slice(0, -1) : line;
  return text.length > LOG_LINE_MAX_LENGTH ? `${text.slice(0, LOG_LINE_MAX_LENGTH)}…` : text;
}

const STORM_HINT_LENGTH = 60;

/**
 * A search hint that finds the line again without sensitive text: the line as it is when
 * redaction changed nothing, else only the whole words before the first redacted part.
 */
function safeSearchHint(raw: string, redacted: string): string {
  if (raw === redacted) return raw.slice(0, STORM_HINT_LENGTH);
  let same = 0;
  while (same < raw.length && raw[same] === redacted[same]) same += 1;
  const part = raw.slice(0, Math.min(same, STORM_HINT_LENGTH));
  const lastSpace = Math.max(part.lastIndexOf(' '), part.lastIndexOf('\t'));
  const head = lastSpace > 0 ? part.slice(0, lastSpace).trimEnd() : '';
  return head.length > 0 ? head : redacted.slice(0, STORM_HINT_LENGTH);
}

function splitCompleteLines(data: Buffer): { lines: string[]; remainder: Buffer } {
  const lastNewline = data.lastIndexOf(NEWLINE);
  if (lastNewline === -1) {
    return { lines: [], remainder: data.length > LOG_LINE_MAX_LENGTH * 2 ? Buffer.alloc(0) : data };
  }
  const complete = data.subarray(0, lastNewline);
  const remainder = data.subarray(lastNewline + 1);
  const lines: string[] = [];
  let pos = 0;
  let nl = complete.indexOf(NEWLINE, pos);
  while (nl !== -1) {
    lines.push(cutLine(complete.subarray(pos, nl).toString('utf8')));
    pos = nl + 1;
    nl = complete.indexOf(NEWLINE, pos);
  }
  lines.push(cutLine(complete.subarray(pos).toString('utf8')));
  return { lines, remainder };
}

/**
 * Lightweight background log monitor for active DayZ servers (Tier 3): tails new lines of RPT,
 * Script, and Crash logs from EOF, emits `server.log.alert` SSE events on known diagnostic faults
 * or error-rate storms with per-key cooldowns, and keeps a bounded in-memory ring buffer.
 */
export class ServerLogMonitor {
  private readonly cursors = new Map<string, FileWatchCursor>();
  private readonly alertsByServer = new Map<string, ServerLogAlertDto[]>();
  private readonly cooldowns = new Map<string, number>();
  private readonly errorTimestamps = new Map<string, number[]>();
  private readonly seenServers = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;

  private readonly intervalMs: number;
  private readonly cooldownMs: number;
  private readonly stormWindowMs: number;
  private readonly stormThreshold: number;
  private readonly maxAlertsPerServer: number;
  private readonly now: () => number;

  constructor(private readonly options: ServerLogMonitorOptions) {
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.stormWindowMs = options.stormWindowMs ?? DEFAULT_STORM_WINDOW_MS;
    this.stormThreshold = options.stormThreshold ?? DEFAULT_STORM_THRESHOLD;
    this.maxAlertsPerServer = options.maxAlertsPerServer ?? DEFAULT_MAX_ALERTS_PER_SERVER;
    this.now = options.now ?? (() => Date.now());
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch(error => this.options.onError?.(error));
    }, this.intervalMs);
    this.timer.unref();
  }

  close(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.cursors.clear();
    this.errorTimestamps.clear();
    this.cooldowns.clear();
    this.seenServers.clear();
  }

  getAlerts(serverId: string): ServerLogAlertDto[] {
    return this.alertsByServer.get(serverId) ?? [];
  }

  clearAlerts(serverId: string): void {
    this.alertsByServer.delete(serverId);
  }

  /** One poll cycle; public for deterministic unit tests. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.pollAll();
    } finally {
      this.busy = false;
    }
  }

  private async pollAll(): Promise<void> {
    const activeServers = this.options.listActiveServers();
    const activeIds = new Set(activeServers.map(s => s.id));
    this.pruneInactiveCursors(activeIds);
    for (const id of this.seenServers) {
      if (!activeIds.has(id)) this.seenServers.delete(id);
    }

    for (const server of activeServers) {
      if (!server.profilesDir) continue;
      const firstPoll = !this.seenServers.has(server.id);
      for (const kind of MONITORED_KINDS) {
        try {
          await this.pollServerKind(server, server.profilesDir, kind, firstPoll);
        } catch (error) {
          this.options.onError?.(error);
        }
      }
      this.seenServers.add(server.id);
    }
  }

  private pruneInactiveCursors(activeIds: ReadonlySet<string>): void {
    for (const key of this.cursors.keys()) {
      const serverId = key.slice(0, key.indexOf(':'));
      if (!activeIds.has(serverId)) {
        this.cursors.delete(key);
        this.errorTimestamps.delete(key);
      }
    }
  }

  private async pollServerKind(
    server: MonitoredServerTarget,
    profilesDir: string,
    kind: ServerLogKind,
    firstPoll: boolean,
  ): Promise<void> {
    const newest = await findNewestLogFile(profilesDir, LOG_KIND_CONFIG[kind].pattern);
    if (!newest) return;

    const cursorKey = `${server.id}:${kind}`;
    let existing = this.cursors.get(cursorKey);

    if (!existing) {
      // The first poll of a server starts at EOF so history does not fire stale alerts on boot.
      // A file that appears later (a first crash log) is read from the start.
      existing = {
        fileName: newest.name,
        filePath: newest.path,
        offset: firstPoll ? newest.size : 0,
        pending: Buffer.alloc(0),
      };
      this.cursors.set(cursorKey, existing);
      if (firstPoll) return;
    }

    if (existing.fileName !== newest.name) {
      // Rotated to a newer file after restart: read from byte 0.
      existing.fileName = newest.name;
      existing.filePath = newest.path;
      existing.offset = 0;
      existing.pending = Buffer.alloc(0);
    }

    const lines = await this.readNewLines(existing);
    if (lines.length === 0) return;

    this.inspectLines(server, kind, existing.fileName, lines);
  }

  private async readNewLines(cursor: FileWatchCursor): Promise<string[]> {
    const info = await statFile(cursor.filePath, cursor.fileName);
    if (!info) return [];
    if (info.size < cursor.offset) {
      cursor.offset = 0;
      cursor.pending = Buffer.alloc(0);
    }
    if (info.size === cursor.offset) return [];

    const length = Math.min(info.size - cursor.offset, MAX_BYTES_PER_POLL);
    const chunk = Buffer.alloc(length);
    const handle = await open(cursor.filePath, 'r');
    let bytesRead: number;
    try {
      ({ bytesRead } = await handle.read(chunk, 0, length, cursor.offset));
    } finally {
      await handle.close();
    }
    cursor.offset += bytesRead;

    const data = chunk.subarray(0, bytesRead);
    const combined = cursor.pending.length > 0 ? Buffer.concat([cursor.pending, data]) : data;
    const { lines, remainder } = splitCompleteLines(combined);
    cursor.pending = remainder;
    return lines;
  }

  private inspectLines(
    server: MonitoredServerTarget,
    kind: ServerLogKind,
    fileName: string,
    lines: readonly string[],
  ): void {
    const nowMs = this.now();
    const stormKey = `${server.id}:${kind}`;
    const timestamps = this.errorTimestamps.get(stormKey) ?? [];
    const cutoff = nowMs - this.stormWindowMs;
    const recent = timestamps.filter(ts => ts >= cutoff);

    let lastErrorLine: string | null = null;
    let stormHint = '';
    for (const line of lines) {
      const diagnostic = matchDiagnosticLine(line);
      if (diagnostic) {
        this.emitWithCooldown(`${stormKey}:diag:${diagnostic.code}`, nowMs, {
          serverId: server.id,
          serverName: server.name,
          kind,
          file: fileName,
          alertKind: 'diagnostic',
          severity: diagnostic.severity,
          diagnosticCode: diagnostic.code,
          message: redactIncidentLine(line.trim()),
          searchHint: diagnostic.searchHint,
          count: 1,
        });
      }

      if (detectLogSeverity(line) === 'error') {
        recent.push(nowMs);
        const raw = line.trim();
        lastErrorLine = redactIncidentLine(raw);
        stormHint = safeSearchHint(raw, lastErrorLine);
      }
    }

    this.errorTimestamps.set(stormKey, recent);

    if (recent.length >= this.stormThreshold && lastErrorLine) {
      this.emitWithCooldown(`${stormKey}:storm`, nowMs, {
        serverId: server.id,
        serverName: server.name,
        kind,
        file: fileName,
        alertKind: 'error_storm',
        severity: 'error',
        diagnosticCode: null,
        message: lastErrorLine,
        searchHint: stormHint,
        count: recent.length,
      });
    }
  }

  private emitWithCooldown(
    cooldownKey: string,
    nowMs: number,
    payload: Omit<ServerLogAlertDto, 'id' | 'at'>,
  ): void {
    const lastFired = this.cooldowns.get(cooldownKey);
    if (lastFired !== undefined && nowMs - lastFired < this.cooldownMs) {
      return;
    }
    this.cooldowns.set(cooldownKey, nowMs);

    const alert: ServerLogAlertDto = {
      ...payload,
      id: randomUUID(),
      at: new Date(nowMs).toISOString(),
    };

    const existing = this.alertsByServer.get(payload.serverId) ?? [];
    const updated = [alert, ...existing].slice(0, this.maxAlertsPerServer);
    this.alertsByServer.set(payload.serverId, updated);
    this.options.broadcast(SERVER_LOG_ALERT_EVENT, alert);
  }
}
