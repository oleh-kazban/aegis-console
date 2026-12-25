import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
} from 'node:fs';
import path from 'node:path';

import type { ServerAdmEventDto } from '@aegis/api-contracts';
import { parseAdmLine } from '@aegis/module-api/server';

import type { TacticalEventDto, TacticalPlayerDto } from '../contracts';

const MAX_ADM_TAIL_BYTES = 1024 * 1024;
const MAX_TACTICAL_EVENTS = 150;
const MAX_CACHE_ENTRIES = 32;

export interface AdmSnapshot {
  players: TacticalPlayerDto[];
  events: TacticalEventDto[];
  updatedAt: string | null;
}

export interface AdmCacheEntry {
  signature: string;
  snapshot: AdmSnapshot;
}

export function setBoundedCache<V>(cache: Map<string, V>, key: string, value: V): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

function findLatestAdmFile(
  profilePath: string,
): { filePath: string; mtimeMs: number; size: number } | null {
  if (!existsSync(profilePath)) return null;
  let latest: { filePath: string; mtimeMs: number; size: number } | null = null;
  for (const entry of readdirSync(profilePath, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.adm')) continue;
    const filePath = path.join(profilePath, entry.name);
    try {
      const st = statSync(filePath);
      if (!latest || st.mtimeMs > latest.mtimeMs) {
        latest = { filePath, mtimeMs: st.mtimeMs, size: st.size };
      }
    } catch {
      // Skip unreadable file
    }
  }
  return latest;
}

/** Reads at most the last `maxBytes` of a file; a partial first line is dropped. */
function readTailLines(filePath: string, maxBytes: number): string[] {
  // The mode has no effect on a read-only open; CodeQL (js/insecure-temporary-file) requires it.
  const fd = openSync(filePath, 'r', 0o600);
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    let read = 0;
    while (read < buf.length) {
      const n = readSync(fd, buf, read, buf.length - read, start + read);
      if (n === 0) break;
      read += n;
    }
    const lines = buf.subarray(0, read).toString('utf8').split(/\r?\n/);
    if (start > 0) lines.shift();
    return lines;
  } finally {
    closeSync(fd);
  }
}

function mapAdmCombatEventType(type: ServerAdmEventDto['type']): TacticalEventDto['type'] | null {
  if (type === 'kill' || type === 'hit' || type === 'suicide') return type;
  if (type === 'died') return 'death';
  return null;
}

function applyAdmEvent(
  event: ServerAdmEventDto,
  isRunning: boolean,
  admPlayers: Map<string, TacticalPlayerDto>,
  events: TacticalEventDto[],
): void {
  const playerKey = event.player.uid ?? event.player.name;
  if (event.player.coords) {
    // DayZ ADM logs write pos=<X, Z_north, Y_altitude>.
    const { x, y: zNorth, z: altitude } = event.player.coords;
    admPlayers.set(playerKey, {
      id: playerKey,
      name: event.player.name,
      x,
      z: zNorth,
      y: altitude,
      heading: null,
      online: isRunning && event.type !== 'disconnect',
      lastSeen: event.timestamp,
      source: 'adm',
    });
  } else if (event.type === 'disconnect') {
    const existing = admPlayers.get(playerKey);
    if (existing) {
      existing.online = false;
      existing.lastSeen = event.timestamp ?? existing.lastSeen;
    }
  }

  if (event.otherPlayer?.coords && (event.type === 'kill' || event.type === 'hit')) {
    const otherKey = event.otherPlayer.uid ?? event.otherPlayer.name;
    const { x, y: zNorth, z: altitude } = event.otherPlayer.coords;
    admPlayers.set(otherKey, {
      id: otherKey,
      name: event.otherPlayer.name,
      x,
      z: zNorth,
      y: altitude,
      heading: null,
      online: isRunning,
      lastSeen: event.timestamp,
      source: 'adm',
    });
  }

  const combatType = mapAdmCombatEventType(event.type);
  if (combatType && event.player.coords) {
    events.push({
      // Stable across tail shifts: does not depend on the line index.
      id: `adm-${combatType}-${event.timestamp ?? 'na'}-${event.player.coords.x}-${event.player.coords.y}`,
      type: combatType,
      timestamp: event.timestamp,
      x: event.player.coords.x,
      z: event.player.coords.y,
      playerName: event.player.name,
      otherPlayerName: event.otherPlayer?.name ?? null,
      weapon: event.weapon,
      distance: event.distance,
    });
  }
}

export function collectAdmSnapshot(
  profilePath: string | null,
  isRunning: boolean,
  cache?: Map<string, AdmCacheEntry>,
): AdmSnapshot {
  if (!profilePath) return { players: [], events: [], updatedAt: null };
  const latestAdm = findLatestAdmFile(profilePath);
  if (!latestAdm) return { players: [], events: [], updatedAt: null };

  const signature = `${latestAdm.filePath}|${latestAdm.mtimeMs}|${latestAdm.size}|${isRunning ? 1 : 0}`;
  const cached = cache?.get(profilePath);
  if (cached && cached.signature === signature) {
    return cached.snapshot;
  }

  const admPlayers = new Map<string, TacticalPlayerDto>();
  const events: TacticalEventDto[] = [];
  let lines: string[];
  try {
    lines = readTailLines(latestAdm.filePath, MAX_ADM_TAIL_BYTES);
  } catch {
    return { players: [], events: [], updatedAt: null };
  }

  for (let i = 0; i < lines.length; i++) {
    const parsed = parseAdmLine(lines[i], i + 1);
    if (parsed) applyAdmEvent(parsed, isRunning, admPlayers, events);
  }

  const snapshot = {
    players: [...admPlayers.values()].sort((a, b) => a.name.localeCompare(b.name)),
    events: events.slice(-MAX_TACTICAL_EVENTS).reverse(),
    updatedAt: new Date(latestAdm.mtimeMs).toISOString(),
  };
  if (cache) {
    setBoundedCache(cache, profilePath, { signature, snapshot });
  }
  return snapshot;
}
