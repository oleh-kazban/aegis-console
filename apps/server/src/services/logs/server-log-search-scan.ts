import type { LogSeverity, LogSeverityFilter } from '@aegis/api-contracts';

export interface StoredHit {
  line: string;
  severity: LogSeverity | null;
  isMatch: boolean;
}

interface BoundaryLine {
  indexFromEof: number;
  line: string;
  severity: LogSeverity | null;
}

export interface ChunkData {
  lines: string[];
  matched: boolean[];
  severities: (LogSeverity | null)[];
  baseIndexFromEof: number;
}

export interface ScanState {
  kept: Map<number, StoredHit>;
  matchCount: number;
  truncated: boolean;
  totalScannedLines: number;
  newerHeadLines: BoundaryLine[];
  pendingBeforeContext: number;
}

function matchesSeverity(effective: LogSeverity | null, filter: LogSeverityFilter): boolean {
  return filter === 'all' || effective === filter;
}

function lineIndexFromEof(chunk: ChunkData, lineIndex: number): number {
  return chunk.baseIndexFromEof + (chunk.lines.length - 1 - lineIndex);
}

function upsertHit(map: Map<number, StoredHit>, indexFromEof: number, entry: StoredHit): void {
  const existing = map.get(indexFromEof);
  if (!existing) {
    map.set(indexFromEof, entry);
    return;
  }
  if (entry.isMatch) {
    existing.isMatch = true;
  }
}

function applyPendingBeforeContext(state: ScanState, chunk: ChunkData): void {
  if (state.pendingBeforeContext <= 0) {
    return;
  }
  const take = Math.min(state.pendingBeforeContext, chunk.lines.length);
  for (let offset = 0; offset < take; offset += 1) {
    const i = chunk.lines.length - 1 - offset;
    upsertHit(state.kept, lineIndexFromEof(chunk, i), {
      line: chunk.lines[i],
      severity: chunk.severities[i],
      isMatch: false,
    });
  }
  state.pendingBeforeContext -= take;
}

function addAfterContext(
  state: ScanState,
  chunk: ChunkData,
  matchIndex: number,
  context: number,
): void {
  for (let d = 1; d <= context; d += 1) {
    const target = matchIndex + d;
    if (target < chunk.lines.length) {
      upsertHit(state.kept, lineIndexFromEof(chunk, target), {
        line: chunk.lines[target],
        severity: chunk.severities[target],
        isMatch: false,
      });
      continue;
    }
    const spill = state.newerHeadLines[target - chunk.lines.length];
    if (spill) {
      upsertHit(state.kept, spill.indexFromEof, {
        line: spill.line,
        severity: spill.severity,
        isMatch: false,
      });
    }
  }
}

function addBeforeContext(
  state: ScanState,
  chunk: ChunkData,
  matchIndex: number,
  context: number,
): void {
  for (let d = 1; d <= context; d += 1) {
    const target = matchIndex - d;
    if (target >= 0) {
      upsertHit(state.kept, lineIndexFromEof(chunk, target), {
        line: chunk.lines[target],
        severity: chunk.severities[target],
        isMatch: false,
      });
    } else {
      state.pendingBeforeContext = Math.max(state.pendingBeforeContext, context - matchIndex);
    }
  }
}

function captureNewerHeadLines(chunk: ChunkData, context: number): BoundaryLine[] {
  if (context <= 0) {
    return [];
  }
  const count = Math.min(context, chunk.lines.length);
  const head: BoundaryLine[] = [];
  for (let i = 0; i < count; i += 1) {
    head.push({
      indexFromEof: lineIndexFromEof(chunk, i),
      line: chunk.lines[i],
      severity: chunk.severities[i],
    });
  }
  return head;
}

export function scanChunkBackwards(
  state: ScanState,
  chunk: ChunkData,
  params: {
    severity: LogSeverityFilter;
    context: number;
    limit: number;
  },
): boolean {
  applyPendingBeforeContext(state, chunk);

  if (state.matchCount >= params.limit) {
    state.totalScannedLines += chunk.lines.length;
    if (state.pendingBeforeContext === 0) {
      state.truncated = true;
      return true;
    }
    state.newerHeadLines = [];
    return false;
  }

  let hitLimit = false;
  for (let i = chunk.lines.length - 1; i >= 0; i -= 1) {
    const line = chunk.lines[i];
    const sev = chunk.severities[i];
    if (!matchesSeverity(sev, params.severity) || !chunk.matched[i]) {
      continue;
    }
    if (state.matchCount >= params.limit) {
      state.truncated = true;
      hitLimit = true;
      break;
    }
    state.matchCount += 1;
    upsertHit(state.kept, lineIndexFromEof(chunk, i), { line, severity: sev, isMatch: true });
    if (params.context > 0) {
      addAfterContext(state, chunk, i, params.context);
      addBeforeContext(state, chunk, i, params.context);
    }
  }

  state.totalScannedLines += chunk.lines.length;
  state.newerHeadLines = captureNewerHeadLines(chunk, params.context);
  return hitLimit && state.pendingBeforeContext === 0;
}
