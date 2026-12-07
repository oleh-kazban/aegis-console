import type { ReactNode } from 'react';

export type LogSeverity = 'error' | 'warning';

export interface LogViewerProps {
  /**
   * All lines to show; the viewer renders only the visible window (windowing). Ctrl+A, copy and
   * the browser's find therefore see only the rendered rows (DSM-00210, DSM-00211).
   */
  lines: readonly string[];

  /** Line number of `lines[0]` in the file. @default 1 */
  firstLineNumber?: number;

  /**
   * Whether the view sticks to the newest line. Controlled when set; the viewer still reports
   * changes (user scrolls up → `false`, back to the bottom or "Jump to latest" → `true`).
   */
  following?: boolean;
  onFollowingChange?: (following: boolean) => void;

  /** Colours a line; defaults to `detectLogSeverity` (DayZ RPT/ADM/script wording). */
  getSeverity?: (line: string) => LogSeverity | null;

  /** Accessible name of the log region */
  ariaLabel: string;

  /**
   * Height of the scroll area: a number is px, a string is any CSS height (`'60vh'`, `'100%'`).
   * It stays fixed so windowing is cheap. @default 480
   */
  height?: number | string;

  /** Shown when there are no lines. @default messages.logViewer.empty ('No log lines yet.') */
  emptyText?: ReactNode;

  className?: string;
}
