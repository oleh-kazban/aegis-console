import { type FileHandle, open } from 'node:fs/promises';

import {
  isLogContinuationLine,
  LOG_LINE_MAX_LENGTH,
  LOG_SEARCH_DEFAULT_LIMIT,
  type LogSearchMode,
  type LogSeverity,
  type LogSeverityFilter,
  resolveEffectiveSeverity,
  type ServerLogSearchMatchDto,
} from '@aegis/api-contracts';

import { countLines } from './server-log';
import { buildLineMatcher, type LineMatcher } from './server-log-line-matcher';
import {
  type ChunkData,
  scanChunkBackwards,
  type ScanState,
  type StoredHit,
} from './server-log-search-scan';

export { InvalidSearchRegexError } from './server-log-line-matcher';

const NEWLINE = 0x0a;
const BOM = '\uFEFF';
const DEFAULT_CHUNK_BYTES = 256 * 1024;
const DEFAULT_MAX_DURATION_MS = 2_000;
// Upper bound for bytes held back so a stack trace is scanned together with its parent entry.
const MAX_CONTINUATION_CARRY_BYTES = 1024 * 1024;

export interface SearchLogFileOptions {
  filePath: string;
  fileSize: number;
  query: string;
  mode: LogSearchMode;
  caseSensitive: boolean;
  severity: LogSeverityFilter;
  context?: number;
  limit?: number;
  signal?: AbortSignal;
  chunkBytes?: number;
  maxDurationMs?: number;
}

export interface SearchLogFileResult {
  matches: ServerLogSearchMatchDto[];
  matchCount: number;
  truncated: boolean;
  scannedBytes: number;
}

function cutLine(line: string): string {
  const text = line.endsWith('\r') ? line.slice(0, -1) : line;
  return text.length > LOG_LINE_MAX_LENGTH ? `${text.slice(0, LOG_LINE_MAX_LENGTH)}…` : text;
}

function stripBomIfNeeded(text: string, stripBom: boolean): string {
  return stripBom && text.startsWith(BOM) ? text.slice(BOM.length) : text;
}

function splitBufferLines(buffer: Buffer, startsAtFileOrigin: boolean): string[] {
  if (buffer.length === 0) {
    return [];
  }
  const lines: string[] = [];
  let pos = 0;
  let nl = buffer.indexOf(NEWLINE, pos);
  while (nl !== -1) {
    const raw = buffer.subarray(pos, nl).toString('utf8');
    lines.push(cutLine(stripBomIfNeeded(raw, startsAtFileOrigin && pos === 0)));
    pos = nl + 1;
    nl = buffer.indexOf(NEWLINE, pos);
  }
  if (pos < buffer.length) {
    const raw = buffer.subarray(pos).toString('utf8');
    lines.push(cutLine(stripBomIfNeeded(raw, startsAtFileOrigin && pos === 0)));
  }
  return lines;
}

function computeChunkSeverities(lines: string[]): (LogSeverity | null)[] {
  const severities: (LogSeverity | null)[] = new Array(lines.length);
  let prev: LogSeverity | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    prev = resolveEffectiveSeverity(lines[i], prev);
    severities[i] = prev;
  }
  return severities;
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

function dropEofTrailingNewline(segment: Buffer, isFirstChunk: boolean): Buffer {
  if (isFirstChunk && segment.length > 0 && segment[segment.length - 1] === NEWLINE) {
    return segment.subarray(0, segment.length - 1);
  }
  return segment;
}

async function finalizeSearchResult(
  filePath: string,
  fileSize: number,
  completeStartByte: number,
  state: ScanState,
): Promise<SearchLogFileResult> {
  const scannedBytes = Math.max(0, fileSize - completeStartByte);
  if (state.kept.size === 0) {
    return { matches: [], matchCount: 0, truncated: state.truncated, scannedBytes };
  }

  const linesBeforeStop = completeStartByte > 0 ? await countLines(filePath, completeStartByte) : 0;
  const totalFileLines = linesBeforeStop + state.totalScannedLines;

  const sortedKeys = Array.from(state.kept.keys()).sort((a, b) => b - a);
  const matches: ServerLogSearchMatchDto[] = sortedKeys.map(indexFromEof => {
    const entry = state.kept.get(indexFromEof) as StoredHit;
    return {
      lineNumber: Math.max(1, totalFileLines - indexFromEof),
      line: entry.line,
      severity: entry.severity,
      isMatch: entry.isMatch,
    };
  });

  return {
    matches,
    matchCount: state.matchCount,
    truncated: state.truncated,
    scannedBytes,
  };
}

function combineChunkSlice(buffer: Buffer, bytesRead: number, trailing: Buffer): Buffer {
  const slice = bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead);
  return trailing.length > 0 ? Buffer.concat([slice, trailing]) : slice;
}

async function openOrDispose(filePath: string, matcher: LineMatcher): Promise<FileHandle> {
  try {
    return await open(filePath, 'r');
  } catch (error) {
    matcher.dispose();
    throw error;
  }
}

/** Matches and scans one chunk; true when the scan must stop (regex timeout or limit reached). */
async function scanLines(
  state: ScanState,
  matcher: LineMatcher,
  lines: string[],
  params: { severity: LogSeverityFilter; context: number; limit: number; deadline: number },
): Promise<boolean> {
  const matched = await matcher.matchLines(lines, params.deadline - Date.now());
  if (!matched) {
    state.truncated = true;
    return true;
  }
  const chunk: ChunkData = {
    lines,
    matched,
    severities: computeChunkSeverities(lines),
    baseIndexFromEof: state.totalScannedLines,
  };
  return scanChunkBackwards(state, chunk, params);
}

function shouldHoldBack(lines: string[], position: number, carriedBytes: number): boolean {
  return (
    position > 0 &&
    lines.length > 0 &&
    isLogContinuationLine(lines[0]) &&
    carriedBytes < MAX_CONTINUATION_CARRY_BYTES
  );
}

function isScanStopped(signal: AbortSignal | undefined, deadline: number): boolean {
  return Boolean(signal?.aborted) || Date.now() > deadline;
}

/**
 * Scans a log file backwards from EOF in bounded chunks so the newest matches are returned first
 * without reading the whole file into memory. Exact 1-based line numbers are resolved via
 * `countLines` only for the un-scanned prefix (if any).
 */
export async function searchLogFile(options: SearchLogFileOptions): Promise<SearchLogFileResult> {
  const {
    filePath,
    fileSize,
    query,
    mode,
    caseSensitive,
    severity,
    context = 0,
    limit = LOG_SEARCH_DEFAULT_LIMIT,
    signal,
    chunkBytes = DEFAULT_CHUNK_BYTES,
    maxDurationMs = DEFAULT_MAX_DURATION_MS,
  } = options;

  // Validate the matcher before opening the file so invalid regexes fail fast.
  const matcher = buildLineMatcher(query, mode, caseSensitive);
  if (fileSize <= 0) {
    matcher.dispose();
    return { matches: [], matchCount: 0, truncated: false, scannedBytes: 0 };
  }

  const deadline = Date.now() + maxDurationMs;
  const state: ScanState = {
    kept: new Map(),
    matchCount: 0,
    truncated: false,
    totalScannedLines: 0,
    newerHeadLines: [],
    pendingBeforeContext: 0,
  };

  let position = fileSize;
  let completeStartByte = fileSize;
  let trailingFragment: Buffer = Buffer.alloc(0);

  const handle = await openOrDispose(filePath, matcher);
  try {
    while (position > 0) {
      if (isScanStopped(signal, deadline)) {
        state.truncated = true;
        break;
      }

      const readSize = Math.min(chunkBytes, position);
      const nextPosition = position - readSize;
      const buffer = Buffer.alloc(readSize);
      const { bytesRead } = await handle.read(buffer, 0, readSize, nextPosition);
      if (bytesRead === 0) {
        break;
      }

      const combined = combineChunkSlice(buffer, bytesRead, trailingFragment);
      const split = splitCombinedChunk(combined, nextPosition);
      trailingFragment = split.trailingFragment;
      position = nextPosition;

      if (!split.completeSegment) {
        continue;
      }

      const segment = dropEofTrailingNewline(split.completeSegment, state.totalScannedLines === 0);
      const lines = splitBufferLines(segment, position === 0);
      // A chunk must not start with a stack frame: hold it back until its parent entry is read.
      if (shouldHoldBack(lines, position, combined.length)) {
        trailingFragment = combined;
        continue;
      }
      completeStartByte = split.completeStartByte;
      if (lines.length === 0) {
        continue;
      }

      const params = { severity, context, limit, deadline };
      if (await scanLines(state, matcher, lines, params)) {
        break;
      }
    }
  } finally {
    matcher.dispose();
    await handle.close();
  }

  return finalizeSearchResult(filePath, fileSize, completeStartByte, state);
}
