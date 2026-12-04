import type { LogSeverity } from './LogViewer.types';

// Optional clock prefix (`12:03:11` or `12:03:11.123`, optionally followed by `|`).
const CLOCK_PREFIX = /^\s*(?:\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\s*(?:\|\s*)?)?/;
// The level word right after the prefix.
const LEVEL_WORD = /^(error|warn(?:ing)?)(?!\w)/i;
// Words that mark a failure wherever they appear in the message.
const FAILURE_WORD = /\b(?:exception|crash(?:ed|es)?|fatal)\b/i;
// Script log lines mark the level as `SCRIPT    (E):` or `(W):` at the start.
const SCRIPT_PATTERN = /^\s*SCRIPT\s+\(([EW])\)/;

/**
 * Severity of a DayZ log line for colouring. Only the level position of the line format counts:
 * `[time] Error ...`, `[time] | WARNING | ...` and script `(E)` / `(W)`. A level word inside the
 * message (a player named Error) does not match. The whole words exception, crash and fatal count
 * as errors anywhere in the line. Anything else gives `null`.
 */
export function detectLogSeverity(line: string): LogSeverity | null {
  const rest = line.replace(CLOCK_PREFIX, '');
  const script = SCRIPT_PATTERN.exec(rest)?.[1];
  if (script) return script === 'E' ? 'error' : 'warning';
  const level = LEVEL_WORD.exec(rest)?.[1]?.toLowerCase();
  if (!level) return FAILURE_WORD.test(rest) ? 'error' : null;
  return level === 'error' ? 'error' : 'warning';
}
