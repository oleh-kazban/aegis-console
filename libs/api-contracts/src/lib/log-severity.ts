import { z } from 'zod';

export const LOG_SEVERITY_VALUES = ['error', 'warning'] as const;
export const logSeveritySchema = z.enum(LOG_SEVERITY_VALUES);
export type LogSeverity = z.infer<typeof logSeveritySchema>;

// Optional clock prefix (`12:03:11` or `12:03:11.123`, optionally followed by `|`).
const CLOCK_PREFIX = /^\s*(?:\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\s*(?:\|\s*)?)?/;
// Leading clock timestamp (used to detect the start of a fresh log entry).
const HAS_CLOCK_PREFIX = /^\s*\d{1,2}:\d{2}:\d{2}/;
// The level word right after the prefix.
const LEVEL_WORD = /^(error|warn(?:ing)?)(?!\w)/i;
// Words that mark a failure wherever they appear in the message.
const FAILURE_WORD = /\b(?:exception|crash(?:ed|es)?|fatal)\b/i;
// Script log lines mark the level as `SCRIPT    (E):` or `(W):` at the start.
const SCRIPT_PATTERN = /^\s*SCRIPT\s+\(([EW])\)/;
// Any Enforce script tagged line (`SCRIPT    (I):`, `(E):`, `(W):`, etc.).
const SCRIPT_ANY_TAG = /^\s*SCRIPT\s+\([A-Z]\)/;
// Indented continuation or DayZ Enforce exception / callstack frame line.
const CONTINUATION_LINE =
  /^(?:[ \t]+\S|(?:Class|Function|Entity id)\s*:|Stack trace:|scripts\/[\w/.-]+\.c:\d+)/;

/**
 * Severity of a DayZ log line for colouring and filtering. Only the level position of the line
 * format counts: `[time] Error ...`, `[time] | WARNING | ...` and script `(E)` / `(W)`. A level
 * word inside the message (a player named Error) does not match. The whole words exception, crash
 * and fatal count as errors anywhere in the line. Anything else gives `null`.
 */
export function detectLogSeverity(line: string): LogSeverity | null {
  const rest = line.replace(CLOCK_PREFIX, '');
  const script = SCRIPT_PATTERN.exec(rest)?.[1];
  if (script) return script === 'E' ? 'error' : 'warning';
  const level = LEVEL_WORD.exec(rest)?.[1]?.toLowerCase();
  if (!level) return FAILURE_WORD.test(rest) ? 'error' : null;
  return level === 'error' ? 'error' : 'warning';
}

/**
 * True when `line` looks like a stack-trace or indented continuation belonging to the preceding
 * log entry rather than a fresh timestamped or script-tagged entry.
 */
export function isLogContinuationLine(line: string): boolean {
  if (line.length === 0 || HAS_CLOCK_PREFIX.test(line) || SCRIPT_ANY_TAG.test(line)) {
    return false;
  }
  return CONTINUATION_LINE.test(line);
}

/**
 * Effective severity of `line`, inheriting `previousSeverity` across stack-trace continuations
 * so severity filtering keeps Enforce/RPT callstacks attached to their parent error.
 */
export function resolveEffectiveSeverity(
  line: string,
  previousSeverity: LogSeverity | null,
): LogSeverity | null {
  const own = detectLogSeverity(line);
  if (own !== null) {
    return own;
  }
  if (previousSeverity !== null && isLogContinuationLine(line)) {
    return previousSeverity;
  }
  return null;
}
