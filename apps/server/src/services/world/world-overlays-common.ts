import { closeSync, existsSync, fstatSync, openSync, readSync } from 'node:fs';

import type {
  MapOverlayLayerDto,
  MapOverlayLegendItemDto,
  MapOverlayPointDto,
} from '@aegis/api-contracts';

/** Mission and profile files are read whole; anything larger is skipped. */
export const MAX_CONFIG_FILE_BYTES = 5 * 1024 * 1024;

export interface GasAnchorSite {
  name: string;
  x: number;
  z: number;
  radius: number;
}

export function buildLegend(
  counts: Map<string, { color: string; count: number }>,
  labelKeys: Record<string, string> = {},
): MapOverlayLegendItemDto[] {
  return [...counts.entries()]
    .map(([label, info]) => ({
      label,
      ...(labelKeys[label] ? { labelKey: labelKeys[label] } : {}),
      color: info.color,
      count: info.count,
    }))
    .sort((a, b) => b.count - a.count);
}

export function toWorldPoint(coords: number[] | undefined): MapOverlayPointDto | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const x = coords[0];
  const z = coords.length >= 3 ? coords[2] : coords[1];
  if (
    typeof x !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(z)
  ) {
    return null;
  }
  // Filter out local/relative offsets (e.g. object-attached patrols near 0,0)
  if (x <= 10 && z <= 10) return null;
  return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
}

/**
 * Checks and reads one open descriptor, so the file cannot be swapped or outgrow the cap in between.
 * `text` is null for a file over the cap; throws when the file cannot be read.
 */
export function readFileCapped(
  filePath: string,
  maxBytes: number,
): { text: string | null; size: number; mtimeMs: number } {
  // The mode has no effect on a read-only open; CodeQL (js/insecure-temporary-file) requires it.
  const fd = openSync(filePath, 'r', 0o600);
  try {
    const stats = fstatSync(fd);
    // Windows opens a folder and reports size 0, which would read as an empty file.
    if (!stats.isFile()) throw new Error('Not a regular file.');
    const { size, mtimeMs } = stats;
    if (size > maxBytes) return { text: null, size, mtimeMs };
    const buf = Buffer.alloc(size);
    let read = 0;
    while (read < size) {
      const n = readSync(fd, buf, read, size - read, read);
      if (n === 0) break;
      read += n;
    }
    return { text: buf.toString('utf8', 0, read), size, mtimeMs };
  } finally {
    closeSync(fd);
  }
}

/** Returns null for a file over the config cap; throws when it cannot be read. */
export function readTextCapped(filePath: string): string | null {
  return readFileCapped(filePath, MAX_CONFIG_FILE_BYTES).text;
}

export function readJsonSafe<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    const text = readTextCapped(filePath);
    return text === null ? null : (JSON.parse(text) as T);
  } catch {
    return null;
  }
}

export function firstExistingPath(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function loadJsonFile<T>(candidates: string[]): T | null {
  const filePath = firstExistingPath(candidates.filter(Boolean));
  if (!filePath) return null;
  return readJsonSafe<T>(filePath);
}

export function loadJsonOverlay<T>(
  candidates: string[],
  parser: (raw: T) => MapOverlayLayerDto | null,
): MapOverlayLayerDto | null {
  const parsed = loadJsonFile<T>(candidates);
  return parsed ? parser(parsed) : null;
}
