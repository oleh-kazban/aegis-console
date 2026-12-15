import { ApiError } from '@aegis/api-client';
import {
  type LogSeverity,
  resolveEffectiveSeverity,
  type ServerLogSearchMatchDto,
} from '@aegis/api-contracts';
import type { StatusTagStatus } from '@aegis/ui';

import type { LogStreamStatus } from '../../core/logs/useServerLogStream';

export const MAX_LIVE_BUFFER_LINES = 50_000;

export interface LiveBufferEntry {
  text: string;
  lineNumber: number | null;
  separator?: boolean;
}

export interface LiveBufferState {
  entries: LiveBufferEntry[];
  nextLineNumber: number;
}

export interface ViewerProjection {
  lines: string[];
  lineNumbers: (number | null)[];
  severities: (LogSeverity | null)[];
  separatorIndices: Set<number>;
  dimmedIndices: Set<number>;
}

export function createInitialLiveBuffer(
  lines: readonly string[],
  firstLineNumber: number,
): LiveBufferState {
  const entries: LiveBufferEntry[] = lines.map((text, index) => ({
    text,
    lineNumber: firstLineNumber + index,
  }));
  return {
    entries,
    nextLineNumber: firstLineNumber + lines.length,
  };
}

export function appendLiveLines(
  state: LiveBufferState,
  newLines: readonly string[],
): LiveBufferState {
  if (newLines.length === 0) {
    return state;
  }
  const appended: LiveBufferEntry[] = newLines.map((text, index) => ({
    text,
    lineNumber: state.nextLineNumber + index,
  }));
  const combined = [...state.entries, ...appended];
  const entries =
    combined.length > MAX_LIVE_BUFFER_LINES
      ? combined.slice(combined.length - MAX_LIVE_BUFFER_LINES)
      : combined;
  return {
    entries,
    nextLineNumber: state.nextLineNumber + newLines.length,
  };
}

export function appendRotationSeparator(state: LiveBufferState, label: string): LiveBufferState {
  const combined: LiveBufferEntry[] = [
    ...state.entries,
    { text: label, lineNumber: null, separator: true },
  ];
  const entries =
    combined.length > MAX_LIVE_BUFFER_LINES
      ? combined.slice(combined.length - MAX_LIVE_BUFFER_LINES)
      : combined;
  return {
    entries,
    nextLineNumber: 1,
  };
}

export function projectLiveBuffer(entries: readonly LiveBufferEntry[]): ViewerProjection {
  const lines: string[] = [];
  const lineNumbers: (number | null)[] = [];
  const severities: (LogSeverity | null)[] = [];
  const separatorIndices = new Set<number>();
  const dimmedIndices = new Set<number>();

  let prevSeverity: LogSeverity | null = null;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    lines.push(entry.text);
    lineNumbers.push(entry.lineNumber);
    if (entry.separator) {
      separatorIndices.add(i);
      severities.push(null);
      prevSeverity = null;
      continue;
    }
    prevSeverity = resolveEffectiveSeverity(entry.text, prevSeverity);
    severities.push(prevSeverity);
  }

  return { lines, lineNumbers, severities, separatorIndices, dimmedIndices };
}

export function projectSearchMatches(
  matches: readonly ServerLogSearchMatchDto[],
  gapLabel: string,
  showGaps: boolean,
): ViewerProjection {
  const lines: string[] = [];
  const lineNumbers: (number | null)[] = [];
  const severities: (LogSeverity | null)[] = [];
  const separatorIndices = new Set<number>();
  const dimmedIndices = new Set<number>();

  let previousLineNumber: number | null = null;
  for (const hit of matches) {
    if (showGaps && previousLineNumber !== null && hit.lineNumber > previousLineNumber + 1) {
      separatorIndices.add(lines.length);
      lines.push(gapLabel);
      lineNumbers.push(null);
      severities.push(null);
    }
    const rowIndex = lines.length;
    lines.push(hit.line);
    lineNumbers.push(hit.lineNumber);
    severities.push(hit.severity);
    if (!hit.isMatch) {
      dimmedIndices.add(rowIndex);
    }
    previousLineNumber = hit.lineNumber;
  }

  return { lines, lineNumbers, severities, separatorIndices, dimmedIndices };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function resolveStatusTag(params: {
  isLiveTail: boolean;
  streamStatus: LogStreamStatus;
  selectedFile: string | undefined;
  activeFile: string | null;
}): {
  status: StatusTagStatus;
  labelKey: 'live' | 'reconnecting' | 'connecting' | 'historical' | 'stopped';
} {
  if (params.isLiveTail) {
    if (params.streamStatus === 'live') return { status: 'online', labelKey: 'live' };
    if (params.streamStatus === 'reconnecting')
      return { status: 'warning', labelKey: 'reconnecting' };
    return { status: 'restarting', labelKey: 'connecting' };
  }
  if (params.selectedFile && params.activeFile && params.selectedFile !== params.activeFile) {
    return { status: 'neutral', labelKey: 'historical' };
  }
  return { status: 'stopped', labelKey: 'stopped' };
}

export function isInvalidRegexError(error: unknown): boolean {
  return error instanceof ApiError && error.errorCode === 'SERVER_LOG_SEARCH_REGEX_INVALID';
}
