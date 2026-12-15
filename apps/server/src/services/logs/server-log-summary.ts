import { open } from 'node:fs/promises';

import {
  detectLogSeverity,
  isLogContinuationLine,
  LOG_LINE_MAX_LENGTH,
  type LogDiagnosticCode,
  type LogSeverity,
  type ServerLogDiagnosticDto,
  type ServerLogIssueGroupDto,
} from '@aegis/api-contracts';

import { countLines } from './server-log';
import { DIAGNOSTIC_RULES, MAX_SEARCH_HINT_LENGTH } from './server-log-diagnostics';

export { matchDiagnosticLine } from './server-log-diagnostics';

const NEWLINE = 0x0a;
const BOM = '\uFEFF';
const DEFAULT_CHUNK_BYTES = 256 * 1024;
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_MAX_DURATION_MS = 2_000;
const DEFAULT_MAX_ISSUES = 50;
const MAX_FINGERPRINT_LENGTH = 160;

const CLOCK_EXTRACT = /^\s*(\d{1,2}:\d{2}:\d{2}(?:\.\d+)?)\s*(?:\|\s*)?/;
const STACK_FRAME_HINT = /(?:scripts\/[\w/.-]+\.c:\d+|Function:\s*'[^']+')/;

export interface SummarizeLogFileOptions {
  filePath: string;
  fileSize: number;
  signal?: AbortSignal;
  chunkBytes?: number;
  maxBytes?: number;
  maxDurationMs?: number;
  maxIssues?: number;
}

export interface SummarizeLogFileResult {
  errorCount: number;
  warningCount: number;
  issues: ServerLogIssueGroupDto[];
  diagnostics: ServerLogDiagnosticDto[];
  truncated: boolean;
  scannedBytes: number;
}

interface IssueAccumulator {
  fingerprint: string;
  severity: LogSeverity;
  sample: string;
  frame: string | null;
  searchHint: string;
  count: number;
  /** Stored as `indexFromEof`; converted to 1-based lineNumber once scan finishes. */
  firstIndexFromEof: number;
  lastIndexFromEof: number;
  firstSeen: string | null;
  lastSeen: string | null;
}

interface DiagnosticAccumulator {
  code: LogDiagnosticCode;
  severity: LogSeverity;
  indexFromEof: number;
  line: string;
  searchHint: string;
}

interface SummaryState {
  errorCount: number;
  warningCount: number;
  groups: Map<string, IssueAccumulator>;
  diagnostics: Map<LogDiagnosticCode, DiagnosticAccumulator>;
  totalScannedLines: number;
  truncated: boolean;
}

function cutLine(line: string): string {
  const text = line.endsWith('\r') ? line.slice(0, -1) : line;
  return text.length > LOG_LINE_MAX_LENGTH ? `${text.slice(0, LOG_LINE_MAX_LENGTH)}…` : text;
}

function stripBomIfNeeded(text: string, stripBom: boolean): string {
  return stripBom && text.startsWith(BOM) ? text.slice(BOM.length) : text;
}

function splitBufferLines(buffer: Buffer, startsAtFileOrigin: boolean): string[] {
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

/** Strips clock prefix and normalizes volatile tokens (hex, coords, IDs) into a stable key. */
export function normalizeIssueFingerprint(line: string): {
  timestamp: string | null;
  message: string;
  fingerprint: string;
  searchHint: string;
} {
  const clockMatch = CLOCK_EXTRACT.exec(line);
  const timestamp = clockMatch?.[1] ?? null;
  const message = (clockMatch ? line.slice(clockMatch[0].length) : line).trim();
  const safeMessage = message.length > 0 ? message : line.trim();

  const normalized = safeMessage
    .replace(/0x[0-9a-f]+/gi, '<hex>')
    .replace(/<[-\d.]+,\s*[-\d.]+,\s*[-\d.]+>/g, '<pos>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\b\d{2,}\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_FINGERPRINT_LENGTH);

  const searchHint = safeMessage.slice(0, MAX_SEARCH_HINT_LENGTH).trim() || safeMessage;
  return { timestamp, message: safeMessage, fingerprint: normalized, searchHint };
}

function extractFrameFromContinuations(lines: string[], headIndex: number): string | null {
  for (let i = headIndex + 1; i < lines.length && i <= headIndex + 8; i += 1) {
    const candidate = lines[i];
    if (!isLogContinuationLine(candidate)) {
      break;
    }
    const match = STACK_FRAME_HINT.exec(candidate);
    if (match) {
      return match[0];
    }
  }
  return null;
}

function recordDiagnostics(state: SummaryState, line: string, indexFromEof: number): void {
  for (const rule of DIAGNOSTIC_RULES) {
    if (state.diagnostics.has(rule.code)) {
      continue; // Scanning newest -> oldest, so first hit is the latest occurrence.
    }
    const matched = rule.match(line);
    if (!matched) {
      continue;
    }
    state.diagnostics.set(rule.code, {
      code: rule.code,
      severity: rule.severity,
      indexFromEof,
      line,
      searchHint: matched.slice(0, MAX_SEARCH_HINT_LENGTH),
    });
  }
}

function recordIssueHead(
  state: SummaryState,
  entry: { lines: string[]; index: number; indexFromEof: number; severity: LogSeverity },
): void {
  const { lines, index, indexFromEof, severity } = entry;
  if (severity === 'error') {
    state.errorCount += 1;
  } else {
    state.warningCount += 1;
  }

  const { timestamp, message, fingerprint, searchHint } = normalizeIssueFingerprint(lines[index]);
  const key = `${severity}:${fingerprint}`;
  const frame = extractFrameFromContinuations(lines, index);
  const existing = state.groups.get(key);

  if (!existing) {
    state.groups.set(key, {
      fingerprint: key,
      severity,
      sample: message,
      frame,
      searchHint,
      count: 1,
      firstIndexFromEof: indexFromEof,
      lastIndexFromEof: indexFromEof,
      firstSeen: timestamp,
      lastSeen: timestamp,
    });
    return;
  }

  existing.count += 1;
  // Moving backwards from EOF: newer occurrences have smaller indexFromEof, older have larger.
  if (indexFromEof > existing.firstIndexFromEof) {
    existing.firstIndexFromEof = indexFromEof;
    existing.firstSeen = timestamp;
  }
  if (!existing.frame && frame) {
    existing.frame = frame;
  }
}

function processChunk(state: SummaryState, lines: string[]): void {
  const baseIndexFromEof = state.totalScannedLines;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    const indexFromEof = baseIndexFromEof + (lines.length - 1 - i);
    recordDiagnostics(state, line, indexFromEof);

    const severity = detectLogSeverity(line);
    if (severity !== null) {
      recordIssueHead(state, { lines, index: i, indexFromEof, severity });
    }
  }
  state.totalScannedLines += lines.length;
}

function isScanStopped(
  signal: AbortSignal | undefined,
  deadline: number,
  bytesReadSoFar: number,
  maxBytes: number,
): boolean {
  return Boolean(signal?.aborted) || Date.now() > deadline || bytesReadSoFar >= maxBytes;
}

async function finalizeSummary(params: {
  filePath: string;
  fileSize: number;
  completeStartByte: number;
  state: SummaryState;
  maxIssues: number;
}): Promise<SummarizeLogFileResult> {
  const { filePath, fileSize, completeStartByte, state, maxIssues } = params;
  const scannedBytes = Math.max(0, fileSize - completeStartByte);
  const hasAny = state.groups.size > 0 || state.diagnostics.size > 0;
  const linesBeforeStop =
    hasAny && completeStartByte > 0 ? await countLines(filePath, completeStartByte) : 0;
  const totalFileLines = linesBeforeStop + state.totalScannedLines;

  const toLineNumber = (indexFromEof: number) => Math.max(1, totalFileLines - indexFromEof);

  const issues: ServerLogIssueGroupDto[] = Array.from(state.groups.values())
    .sort((a, b) => {
      if (a.severity !== b.severity) {
        return a.severity === 'error' ? -1 : 1;
      }
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      return a.lastIndexFromEof - b.lastIndexFromEof;
    })
    .slice(0, maxIssues)
    .map(item => ({
      fingerprint: item.fingerprint,
      severity: item.severity,
      sample: item.sample,
      frame: item.frame,
      searchHint: item.searchHint,
      count: item.count,
      firstLineNumber: toLineNumber(item.firstIndexFromEof),
      lastLineNumber: toLineNumber(item.lastIndexFromEof),
      firstSeen: item.firstSeen,
      lastSeen: item.lastSeen,
    }));

  const diagnostics: ServerLogDiagnosticDto[] = Array.from(state.diagnostics.values()).map(d => ({
    code: d.code,
    severity: d.severity,
    lineNumber: toLineNumber(d.indexFromEof),
    line: d.line,
    searchHint: d.searchHint,
  }));

  return {
    errorCount: state.errorCount,
    warningCount: state.warningCount,
    issues,
    diagnostics,
    truncated: state.truncated,
    scannedBytes,
  };
}

/**
 * Reverse-scans up to `maxBytes` from EOF to group repeated errors/warnings by normalized
 * fingerprint and detect known DayZ boot/crash diagnostic signatures (Tier 2).
 */
export async function summarizeLogFile(
  options: SummarizeLogFileOptions,
): Promise<SummarizeLogFileResult> {
  const {
    filePath,
    fileSize,
    signal,
    chunkBytes = DEFAULT_CHUNK_BYTES,
    maxBytes = DEFAULT_MAX_BYTES,
    maxDurationMs = DEFAULT_MAX_DURATION_MS,
    maxIssues = DEFAULT_MAX_ISSUES,
  } = options;

  if (fileSize <= 0) {
    return {
      errorCount: 0,
      warningCount: 0,
      issues: [],
      diagnostics: [],
      truncated: false,
      scannedBytes: 0,
    };
  }

  const deadline = Date.now() + maxDurationMs;
  const state: SummaryState = {
    errorCount: 0,
    warningCount: 0,
    groups: new Map(),
    diagnostics: new Map(),
    totalScannedLines: 0,
    truncated: false,
  };

  let position = fileSize;
  let completeStartByte = fileSize;
  let trailingFragment: Buffer = Buffer.alloc(0);

  const handle = await open(filePath, 'r');
  try {
    while (position > 0) {
      if (isScanStopped(signal, deadline, fileSize - position, maxBytes)) {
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
      completeStartByte = split.completeStartByte;

      const segment = dropEofTrailingNewline(split.completeSegment, state.totalScannedLines === 0);
      const lines = splitBufferLines(segment, position === 0);
      if (lines.length > 0) {
        processChunk(state, lines);
      }
    }
  } finally {
    await handle.close();
  }

  return finalizeSummary({ filePath, fileSize, completeStartByte, state, maxIssues });
}
