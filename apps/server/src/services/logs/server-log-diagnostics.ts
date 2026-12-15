import type { LogDiagnosticCode, LogSeverity } from '@aegis/api-contracts';

export const MAX_SEARCH_HINT_LENGTH = 80;

interface DiagnosticRule {
  readonly code: LogDiagnosticCode;
  readonly severity: LogSeverity;
  readonly match: (line: string) => string | null;
}

const regexMatcher =
  (pattern: RegExp) =>
  (line: string): string | null =>
    pattern.exec(line)?.[0] ?? null;

const CE_XML_SUBJECT = /\b(?:Central Economy|types\.xml|events\.xml|spawnabletypes\.xml)\b/i;
const CE_XML_FAULT = /\b(?:error|failed|invalid|parse)\b/i;

export const DIAGNOSTIC_RULES: readonly DiagnosticRule[] = [
  {
    code: 'native_crash',
    severity: 'error',
    match: regexMatcher(
      /\b(?:Access Violation|STACK_OVERFLOW|Unhandled exception|writing minidump|\.mdmp)\b/i,
    ),
  },
  {
    code: 'script_compile_error',
    severity: 'error',
    match: regexMatcher(/Can't compile\s+"[^"]+"\s+script module/i),
  },
  {
    code: 'missing_addon',
    severity: 'error',
    match: regexMatcher(/\b(?:Missing addon|requires addon|Addon\s+\S+\s+requires)\b/i),
  },
  {
    code: 'bikey_mismatch',
    severity: 'error',
    match: regexMatcher(/\b(?:Wrong signature for file|Signature check failed|\.bikey)\b/i),
  },
  {
    code: 'ce_xml_error',
    severity: 'error',
    match: line => {
      const subject = CE_XML_SUBJECT.exec(line)?.[0];
      if (!subject || !CE_XML_FAULT.test(line)) {
        return null;
      }
      return subject;
    },
  },
];

/** Matches the first known DayZ boot/crash diagnostic signature on `line`, or `null`. */
export function matchDiagnosticLine(
  line: string,
): { code: LogDiagnosticCode; severity: LogSeverity; searchHint: string } | null {
  for (const rule of DIAGNOSTIC_RULES) {
    const matched = rule.match(line);
    if (matched) {
      return {
        code: rule.code,
        severity: rule.severity,
        searchHint: matched.slice(0, MAX_SEARCH_HINT_LENGTH),
      };
    }
  }
  return null;
}
