import { open } from 'node:fs/promises';

import {
  ADM_EVENTS_DEFAULT_LIMIT,
  type AdmEventType,
  DEFAULT_ADM_EVENT_TYPES,
  LOG_LINE_MAX_LENGTH,
  type ServerAdmEventDto,
} from '@aegis/api-contracts';

import { parseAdmLine } from './server-adm-line-parser';
import { countLines } from './server-log';

export { parseAdmLine } from './server-adm-line-parser';

const NEWLINE = 0x0a;
const BOM = '\uFEFF';
const DEFAULT_CHUNK_BYTES = 256 * 1024;
const DEFAULT_MAX_DURATION_MS = 2_000;

export interface ReadAdmEventsOptions {
  filePath: string;
  fileSize: number;
  types?: readonly AdmEventType[];
  player?: string;
  limit?: number;
  signal?: AbortSignal;
  chunkBytes?: number;
  maxDurationMs?: number;
}

export interface ReadAdmEventsResult {
  events: ServerAdmEventDto[];
  truncated: boolean;
  scannedBytes: number;
}

interface IndexedAdmEvent {
  indexFromEof: number;
  event: ServerAdmEventDto;
}

function cutLine(line: string): string {
  const text = line.endsWith('\r') ? line.slice(0, -1) : line;
  return text.length > LOG_LINE_MAX_LENGTH ? `${text.slice(0, LOG_LINE_MAX_LENGTH)}…` : text;
}

function matchesPlayerFilter(event: ServerAdmEventDto, needle: string): boolean {
  if (needle.length === 0) return true;
  if (event.player.name.toLowerCase().includes(needle)) return true;
  if (event.player.uid?.toLowerCase().includes(needle)) return true;
  if (event.otherPlayer?.name.toLowerCase().includes(needle)) return true;
  if (event.otherPlayer?.uid?.toLowerCase().includes(needle)) return true;
  return false;
}

function splitBufferLines(buffer: Buffer, startsAtFileOrigin: boolean): string[] {
  if (buffer.length === 0) return [];
  const lines: string[] = [];
  let pos = 0;
  let nl = buffer.indexOf(NEWLINE, pos);
  while (nl !== -1) {
    const raw = buffer.subarray(pos, nl).toString('utf8');
    const clean =
      startsAtFileOrigin && pos === 0 && raw.startsWith(BOM) ? raw.slice(BOM.length) : raw;
    lines.push(cutLine(clean));
    pos = nl + 1;
    nl = buffer.indexOf(NEWLINE, pos);
  }
  if (pos < buffer.length) {
    const raw = buffer.subarray(pos).toString('utf8');
    const clean =
      startsAtFileOrigin && pos === 0 && raw.startsWith(BOM) ? raw.slice(BOM.length) : raw;
    lines.push(cutLine(clean));
  }
  return lines;
}

function splitCombinedChunk(
  combined: Buffer,
  nextPosition: number,
): { trailingFragment: Buffer; completeSegment: Buffer | null; completeStartByte: number } {
  if (nextPosition === 0) {
    return { trailingFragment: Buffer.alloc(0), completeSegment: combined, completeStartByte: 0 };
  }
  const firstNewline = combined.indexOf(NEWLINE);
  if (firstNewline === -1) {
    return { trailingFragment: combined, completeSegment: null, completeStartByte: -1 };
  }
  return {
    trailingFragment: combined.subarray(0, firstNewline),
    completeSegment: combined.subarray(firstNewline + 1),
    completeStartByte: nextPosition + firstNewline + 1,
  };
}

function combineChunkSlice(buffer: Buffer, bytesRead: number, trailing: Buffer): Buffer {
  const slice = bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead);
  return trailing.length > 0 ? Buffer.concat([slice, trailing]) : slice;
}

function dropEofTrailingNewline(segment: Buffer, isFirstChunk: boolean): Buffer {
  if (isFirstChunk && segment.length > 0 && segment[segment.length - 1] === NEWLINE) {
    return segment.subarray(0, segment.length - 1);
  }
  return segment;
}

function isScanStopped(signal: AbortSignal | undefined, deadline: number): boolean {
  return Boolean(signal?.aborted) || Date.now() > deadline;
}

function collectChunkAdmEvents(params: {
  lines: string[];
  totalScannedLines: number;
  allowedTypes: ReadonlySet<AdmEventType>;
  playerNeedle: string;
  limit: number;
  collected: IndexedAdmEvent[];
}): boolean {
  const { lines, totalScannedLines, allowedTypes, playerNeedle, limit, collected } = params;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const parsed = parseAdmLine(lines[i], 1);
    if (!parsed || !allowedTypes.has(parsed.type) || !matchesPlayerFilter(parsed, playerNeedle)) {
      continue;
    }
    if (collected.length >= limit) {
      return true;
    }
    collected.push({
      indexFromEof: totalScannedLines + (lines.length - 1 - i),
      event: parsed,
    });
  }
  return false;
}

/**
 * Reverse-scans an `.ADM` log file from EOF and returns the newest matching structured events
 * (newest first) with exact 1-based line numbers.
 */
export async function readAdmEvents(options: ReadAdmEventsOptions): Promise<ReadAdmEventsResult> {
  const {
    filePath,
    fileSize,
    types = DEFAULT_ADM_EVENT_TYPES,
    player = '',
    limit = ADM_EVENTS_DEFAULT_LIMIT,
    signal,
    chunkBytes = DEFAULT_CHUNK_BYTES,
    maxDurationMs = DEFAULT_MAX_DURATION_MS,
  } = options;

  if (fileSize <= 0) {
    return { events: [], truncated: false, scannedBytes: 0 };
  }

  const allowedTypes = new Set<AdmEventType>(types);
  const playerNeedle = player.trim().toLowerCase();
  const deadline = Date.now() + maxDurationMs;

  const collected: IndexedAdmEvent[] = [];
  let truncated = false;
  let totalScannedLines = 0;
  let position = fileSize;
  let completeStartByte = fileSize;
  let trailingFragment: Buffer = Buffer.alloc(0);

  const handle = await open(filePath, 'r');
  try {
    while (position > 0) {
      if (isScanStopped(signal, deadline)) {
        truncated = true;
        break;
      }

      const readSize = Math.min(chunkBytes, position);
      const nextPosition = position - readSize;
      const buffer = Buffer.alloc(readSize);
      const { bytesRead } = await handle.read(buffer, 0, readSize, nextPosition);
      if (bytesRead === 0) break;

      const combined = combineChunkSlice(buffer, bytesRead, trailingFragment);
      const split = splitCombinedChunk(combined, nextPosition);
      trailingFragment = split.trailingFragment;
      position = nextPosition;
      if (!split.completeSegment) continue;

      completeStartByte = split.completeStartByte;
      const segment = dropEofTrailingNewline(split.completeSegment, totalScannedLines === 0);
      const lines = splitBufferLines(segment, position === 0);

      const hitLimit = collectChunkAdmEvents({
        lines,
        totalScannedLines,
        allowedTypes,
        playerNeedle,
        limit,
        collected,
      });
      totalScannedLines += lines.length;
      if (hitLimit) {
        truncated = true;
        break;
      }
    }
  } finally {
    await handle.close();
  }

  const scannedBytes = Math.max(0, fileSize - completeStartByte);
  if (collected.length === 0) {
    return { events: [], truncated, scannedBytes };
  }

  const linesBeforeStop = completeStartByte > 0 ? await countLines(filePath, completeStartByte) : 0;
  const totalFileLines = linesBeforeStop + totalScannedLines;

  const events: ServerAdmEventDto[] = collected.map(({ indexFromEof, event }) => ({
    ...event,
    lineNumber: Math.max(1, totalFileLines - indexFromEof),
  }));

  return { events, truncated, scannedBytes };
}
