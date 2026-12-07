import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useUiMessages } from '../messages';

import { createDiffView } from './CodeEditor.extensions';
import type { CodeDiffViewProps } from './CodeEditor.types';

export type { CodeDiffViewProps };

/** Below this container width (px) a side-by-side diff falls back to the unified layout. */
export const DIFF_SIDE_BY_SIDE_MIN_WIDTH = 480;

export function CodeDiffView({
  original,
  modified,
  language = 'plain',
  layout = 'unified',
  containerClassName = '',
  ariaLabel,
}: CodeDiffViewProps) {
  const { phrases } = useUiMessages().codeEditor;
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    setWidth(element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const entry = entries.at(-1);
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const effectiveLayout =
    layout === 'side-by-side' && (width ?? 0) >= DIFF_SIDE_BY_SIDE_MIN_WIDTH
      ? 'side-by-side'
      : 'unified';
  const measured = width !== null;

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent || !measured) return;
    const view = createDiffView({
      parent,
      original,
      modified,
      language,
      layout: effectiveLayout,
      phrases,
    });
    return () => view.destroy();
  }, [original, modified, language, effectiveLayout, measured, phrases]);

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      className={`overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xs ${containerClassName}`.trim()}
    />
  );
}
