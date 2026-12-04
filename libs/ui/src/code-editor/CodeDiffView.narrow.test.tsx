/// <reference types="vite/client" />
import { EditorView } from '@codemirror/view';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as diffModule from './CodeDiffView';
import { CodeDiffView } from './CodeDiffView';
import type { CodeDiffViewProps } from './CodeEditor.types';

// R-EDT-2 (TD-UI-061). Assumed: named export DIFF_SIDE_BY_SIDE_MIN_WIDTH = 480 from
// CodeDiffView.tsx; the width is read from the container (ResizeObserver contentRect, with
// clientWidth / getBoundingClientRect set to the same value).

const typesSource = (
  import.meta.glob('./CodeEditor.types.ts', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>
)['./CodeEditor.types.ts'];

const ORIGINAL = 'a = 1;\nb = 2;\n';
const MODIFIED = 'a = 1;\nb = 3;\nc = 4;\n';

let width = 800;
let callbacks: ResizeObserverCallback[] = [];

beforeEach(() => {
  width = 800;
  callbacks = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () =>
      ({ width, height: 100, top: 0, left: 0, right: width, bottom: 100, x: 0, y: 0 }) as DOMRect,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function resizeTo(next: number) {
  width = next;
  act(() => {
    for (const cb of callbacks) {
      cb([{ contentRect: { width: next } } as ResizeObserverEntry], {} as ResizeObserver);
    }
  });
}

const renderDiff = (props: Partial<CodeDiffViewProps> = {}) =>
  render(
    <CodeDiffView
      original={ORIGINAL}
      modified={MODIFIED}
      ariaLabel="Diff"
      layout="side-by-side"
      {...props}
    />,
  );

describe('CodeDiffView narrow fallback (R-EDT-2)', () => {
  it('names the threshold constant 480', () => {
    expect((diffModule as Record<string, unknown>).DIFF_SIDE_BY_SIDE_MIN_WIDTH).toBe(480);
  });

  it('stays side by side in a wide container', () => {
    width = 800;
    const { container } = renderDiff();
    expect(container.querySelector('.cm-mergeView')).toBeInTheDocument();
  });

  it('falls back to unified in a narrow container', () => {
    width = 300;
    const { container } = renderDiff();
    resizeTo(300);
    expect(container.querySelector('.cm-mergeView')).not.toBeInTheDocument();
    expect(container.querySelectorAll('.cm-editor')).toHaveLength(1);
  });

  it('switches layout when the container is resized', () => {
    const { container } = renderDiff();
    resizeTo(300);
    expect(container.querySelector('.cm-mergeView')).not.toBeInTheDocument();
    resizeTo(900);
    expect(container.querySelector('.cm-mergeView')).toBeInTheDocument();
  });

  it('treats exactly 480px as wide and 479px as narrow', () => {
    const { container } = renderDiff();
    resizeTo(479);
    expect(container.querySelector('.cm-mergeView')).not.toBeInTheDocument();
    resizeTo(480);
    expect(container.querySelector('.cm-mergeView')).toBeInTheDocument();
  });

  it('requires ariaLabel', () => {
    // @ts-expect-error ariaLabel is required
    const props: CodeDiffViewProps = { original: '', modified: '' };
    expect(props).toBeDefined();
    const block = typesSource.slice(typesSource.indexOf('interface CodeDiffViewProps'));
    expect(block).not.toMatch(/ariaLabel\?:/);
  });

  it('marks added and removed lines with + and - text', () => {
    const { container } = renderDiff({ layout: 'unified' });
    const group = within(screen.getByRole('group', { name: 'Diff' }));
    expect(container.querySelector('.cm-deletedChunk')).toBeInTheDocument();
    expect(group.getAllByText('+').length).toBeGreaterThan(0);
    expect(group.getAllByText('-').length).toBeGreaterThan(0);
  });

  it('does not rebuild the editor when an unrelated prop changes', () => {
    const { container, rerender } = renderDiff({ layout: 'unified' });
    const before = container.querySelector('.cm-content');
    rerender(
      <CodeDiffView
        original={ORIGINAL}
        modified={MODIFIED}
        ariaLabel="Other name"
        containerClassName="h-80"
      />,
    );
    expect(container.querySelector('.cm-content')).toBe(before);
  });
});

describe('CodeDiffView change signs on update', () => {
  const lastEditor = (container: HTMLElement) => {
    const doms = container.querySelectorAll<HTMLElement>('.cm-editor');
    const view = EditorView.findFromDOM(doms[doms.length - 1]);
    if (!view) throw new Error('EditorView not found');
    return view;
  };

  it('keeps the signs after the unified document changes', () => {
    const { container } = renderDiff({ layout: 'unified', onChange: () => {} });
    const view = lastEditor(container);
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: 'd = 5;\n' } });
    });
    const group = within(screen.getByRole('group', { name: 'Diff' }));
    expect(group.getAllByText('+').length).toBeGreaterThan(0);
    expect(group.getAllByText('-').length).toBeGreaterThan(0);
  });

  it('keeps the signs when a modified-side line is edited in a side-by-side view', () => {
    const { container } = renderDiff({ onChange: () => {} });
    const view = lastEditor(container);
    act(() => {
      view.dispatch({ changes: { from: 0, insert: 'x' } });
    });
    expect(within(lastEditor(container).dom).getAllByText('+').length).toBeGreaterThan(0);
  });

  it('shows - on the original side and + on the modified side of a side-by-side view', () => {
    const { container } = renderDiff();
    const [a, b] = Array.from(container.querySelectorAll<HTMLElement>('.cm-editor'));
    expect(within(a).getAllByText('-').length).toBeGreaterThan(0);
    expect(within(a).queryByText('+')).toBeNull();
    expect(within(b).getAllByText('+').length).toBeGreaterThan(0);
    expect(within(b).queryByText('-')).toBeNull();
  });
});
