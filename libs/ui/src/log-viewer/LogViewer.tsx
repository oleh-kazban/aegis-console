import { type UIEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ArrowDownToLine } from 'lucide-react';

import { Button } from '../button';
import { useUiMessages } from '../messages';

import { compileHighlightRegex, renderHighlightedLine } from './highlightLine';
import { detectLogSeverity } from './logSeverity';
import type { LogHighlightOptions, LogSeverity, LogViewerProps } from './LogViewer.types';

export type { LogHighlightOptions, LogSeverity, LogViewerProps };

/** Every row has this height, so the visible window is plain arithmetic (no measuring). */
export const LOG_ROW_HEIGHT = 20;
/** Extra rows rendered above and below the viewport to keep fast scrolling smooth. */
const OVERSCAN = 20;
/** Within this many px of the bottom counts as "at the newest line". */
const BOTTOM_TOLERANCE = 24;
/** Space above the first and below the last line. */
const PADDING_Y = 8;
/** Viewport height assumed until a CSS `height` has been measured. */
const FALLBACK_VIEWPORT = 480;

const SEVERITY_CLASSES: Record<LogSeverity, string> = {
  error: 'text-[var(--color-status-danger)] font-medium',
  warning: 'text-[var(--color-status-warning)]',
};

function computeGutterMaxNumber(
  linesLength: number,
  firstLineNumber: number,
  lineNumbers?: readonly (number | null)[],
): number {
  if (!lineNumbers) {
    return firstLineNumber + Math.max(0, linesLength - 1);
  }
  for (let i = lineNumbers.length - 1; i >= 0; i -= 1) {
    const num = lineNumbers[i];
    if (typeof num === 'number') {
      return num;
    }
  }
  return 1;
}

/**
 * Log viewer for large, growing logs (DSM-00207). Renders only the visible lines, so 100k+
 * lines stay fast; follows the newest line until the user scrolls up, then offers
 * "Jump to latest" with the number of lines that arrived meanwhile.
 *
 * Accessibility: the scroll area is a focusable `role="log"` region (arrow keys / Page Down
 * scroll it), with `aria-live="off"` because a busy server writes hundreds of lines per second
 * and announcing each would drown a screen reader. A separate polite status announces once that
 * following is paused; the visible "Jump to latest" button carries the waiting line count.
 *
 * Limit of windowing: only the rendered rows exist in the DOM, so Ctrl+A, copy and the browser's
 * find see just those rows, not the whole log (DSM-00210, DSM-00211).
 */
export function LogViewer({
  lines,
  firstLineNumber = 1,
  lineNumbers,
  severities,
  separatorIndices,
  dimmedIndices,
  highlight,
  following: followingProp,
  onFollowingChange,
  getSeverity = detectLogSeverity,
  ariaLabel,
  height = FALLBACK_VIEWPORT,
  emptyText,
  className = '',
}: LogViewerProps) {
  const messages = useUiMessages();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [internalFollowing, setInternalFollowing] = useState(true);
  const following = followingProp ?? internalFollowing;
  const [scrollTop, setScrollTop] = useState(0);
  const [measuredHeight, setMeasuredHeight] = useState(FALLBACK_VIEWPORT);
  const viewport = typeof height === 'number' ? height : measuredHeight;
  // Lines present when following stopped (by scrolling or by the parent): later ones are "new".
  const [pausedAt, setPausedAt] = useState(following ? 0 : lines.length);
  const [wasFollowing, setWasFollowing] = useState(following);
  if (following !== wasFollowing) {
    setWasFollowing(following);
    if (!following) {
      setPausedAt(lines.length);
    }
  }

  const highlightRegex = useMemo(() => compileHighlightRegex(highlight), [highlight]);

  const setFollowing = (next: boolean) => {
    if (next === following) {
      return;
    }
    if (followingProp === undefined) {
      setInternalFollowing(next);
    }
    onFollowingChange?.(next);
  };

  // Stick to the newest line while following (new lines, or following switched back on).
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (element && element.clientHeight > 0) setMeasuredHeight(element.clientHeight);
    if (following && element) {
      element.scrollTop = element.scrollHeight;
      setScrollTop(element.scrollTop);
    }
  }, [following, lines.length, height]);

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    setScrollTop(element.scrollTop);
    const atBottom =
      element.scrollTop + element.clientHeight >= element.scrollHeight - BOTTOM_TOLERANCE;
    setFollowing(atBottom);
  };

  const jumpToLatest = () => {
    setFollowing(true);
    const element = scrollRef.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
    }
  };

  const start = Math.max(0, Math.floor((scrollTop - PADDING_Y) / LOG_ROW_HEIGHT) - OVERSCAN);
  const end = Math.min(lines.length, Math.ceil((scrollTop + viewport) / LOG_ROW_HEIGHT) + OVERSCAN);
  const lastNumber = computeGutterMaxNumber(lines.length, firstLineNumber, lineNumbers);
  const numberWidth = `${String(lastNumber).length}ch`;
  const unseen = following ? 0 : Math.max(0, lines.length - pausedAt);

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] ${className}`.trim()}
    >
      <div
        ref={scrollRef}
        role="log"
        aria-label={ariaLabel}
        aria-live="off"
        tabIndex={0} // NOSONAR: keyboard users must focus the log to scroll it (TD-UI-063)
        onScroll={handleScroll}
        style={{ height }}
        className="overflow-auto font-mono text-xs text-[var(--color-text-main)] focus-visible:focus-inset-ring"
      >
        {lines.length === 0 ? (
          <p className="p-4 font-sans text-[var(--color-text-muted)]">
            {emptyText ?? messages.logViewer.empty}
          </p>
        ) : (
          <div
            className="relative w-max min-w-full"
            style={{ height: lines.length * LOG_ROW_HEIGHT + 2 * PADDING_Y }}
          >
            <div style={{ transform: `translateY(${PADDING_Y + start * LOG_ROW_HEIGHT}px)` }}>
              {lines.slice(start, end).map((line, offset) => {
                const index = start + offset;
                if (separatorIndices?.has(index)) {
                  return (
                    <div
                      key={index}
                      role="separator"
                      aria-label={line}
                      className="flex items-center whitespace-pre bg-[var(--color-surface-hover)] px-3 text-[var(--color-text-muted)]"
                      style={{ height: LOG_ROW_HEIGHT, lineHeight: `${LOG_ROW_HEIGHT}px` }}
                    >
                      {line}
                    </div>
                  );
                }

                const lineNumber = lineNumbers ? lineNumbers[index] : firstLineNumber + index;
                const severity = severities ? severities[index] : getSeverity(line);
                const dimmed = dimmedIndices?.has(index) ?? false;
                let textClass: string | undefined;
                if (severity) {
                  textClass = SEVERITY_CLASSES[severity];
                } else if (dimmed) {
                  textClass = 'text-[var(--color-text-muted)]';
                }

                return (
                  <div
                    key={index}
                    data-line={lineNumber ?? undefined}
                    className="group flex whitespace-pre pr-4 hover:bg-[var(--color-surface-hover)]"
                    style={{ height: LOG_ROW_HEIGHT, lineHeight: `${LOG_ROW_HEIGHT}px` }}
                  >
                    {/* Gutter stays visible (and opaque) while scrolling sideways. */}
                    <span
                      className="sticky left-0 mr-3 box-content shrink-0 select-none border-r border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-right text-[var(--color-text-muted)] group-hover:bg-[var(--color-surface-hover)]"
                      style={{ width: numberWidth }}
                    >
                      {lineNumber ?? ''}
                    </span>
                    <span className={textClass}>{renderHighlightedLine(line, highlightRegex)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {!following && lines.length > 0 && (
        <Button
          variant="primary"
          leftIcon={ArrowDownToLine}
          onClick={jumpToLatest}
          className="absolute bottom-3 right-5 shadow-[var(--shadow-card)]"
        >
          {unseen > 0
            ? messages.logViewer.newLines({ count: unseen })
            : messages.logViewer.jumpToLatest}
        </Button>
      )}
      <span role="status" className="sr-only">
        {following ? '' : messages.logViewer.followingPaused}
      </span>
    </div>
  );
}
