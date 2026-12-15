import type { ReactNode } from 'react';

import type { LogHighlightOptions } from './LogViewer.types';

const MAX_HIGHLIGHTS_PER_LINE = 50;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Compiles a highlight matcher once per query change; returns `null` for empty or invalid regex. */
export function compileHighlightRegex(
  options: LogHighlightOptions | null | undefined,
): RegExp | null {
  if (!options || options.query.length === 0) {
    return null;
  }
  const source = options.mode === 'regex' ? options.query : escapeRegex(options.query);
  const flags = options.caseSensitive ? 'g' : 'gi';
  try {
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}

/**
 * Splits a single visible log line into plain text and `<mark>` spans. Guards against zero-length
 * regex matches (`^`, `.*`) and caps highlights per line so pathological patterns never freeze UI.
 */
export function renderHighlightedLine(line: string, matcher: RegExp | null): ReactNode {
  if (!matcher || line.length === 0) {
    return line;
  }
  matcher.lastIndex = 0;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let count = 0;
  let match = matcher.exec(line);

  while (match !== null && count < MAX_HIGHLIGHTS_PER_LINE) {
    const matchedText = match[0];
    if (matchedText.length === 0) {
      break;
    }
    const start = match.index;
    if (start > lastIndex) {
      parts.push(line.slice(lastIndex, start));
    }
    parts.push(
      <mark
        key={`${start}-${count}`}
        className="rounded-sm bg-[var(--color-status-warning)]/25 text-inherit"
      >
        {matchedText}
      </mark>,
    );
    lastIndex = start + matchedText.length;
    count += 1;
    match = matcher.exec(line);
  }

  if (parts.length === 0) {
    return line;
  }
  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}
