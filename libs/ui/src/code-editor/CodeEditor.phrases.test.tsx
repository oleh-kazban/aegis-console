import type { ReactNode } from 'react';

import { EditorView } from '@codemirror/view';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultMessages, type UiMessagesOverride, UiMessagesProvider } from '../messages';

import { CodeDiffView } from './CodeDiffView';
import { CodeEditor } from './CodeEditor';

// R-LNG-8 (docs-internal/product/translations.md): CodeMirror built-in phrases come from the kit messages.
// Assumed contract: UiMessages.codeEditor.phrases is a Record<string, string> (default {}) that
// CodeEditor and CodeDiffView pass to EditorState.phrases.

const PHRASES = { 'Go to line': 'Перейти до рядка', '$ unchanged lines': '$ незмінних рядків' };
const OVERRIDE = { codeEditor: { phrases: PHRASES } } as UiMessagesOverride;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // Side-by-side needs a container wide enough (jsdom has no layout).
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 800);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function views(container: HTMLElement): EditorView[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.cm-editor')).map(dom => {
    const view = EditorView.findFromDOM(dom);
    if (!view) throw new Error('EditorView not found');
    return view;
  });
}

const withPhrases = (node: ReactNode) => (
  <UiMessagesProvider messages={OVERRIDE}>{node}</UiMessagesProvider>
);

describe('CodeMirror phrases (R-LNG-8)', () => {
  it('defaults to no phrase overrides', () => {
    expect((defaultMessages.codeEditor as Record<string, unknown>)['phrases']).toEqual({});
  });

  it('keeps the English phrase in CodeEditor without overrides', () => {
    const { container } = render(<CodeEditor ariaLabel="Config" value="a" />);

    expect(views(container)[0]?.state.phrase('Go to line')).toBe('Go to line');
  });

  it('applies a phrase override in CodeEditor', () => {
    const { container } = render(withPhrases(<CodeEditor ariaLabel="Config" value="a" />));

    expect(views(container)[0]?.state.phrase('Go to line')).toBe('Перейти до рядка');
  });

  it('applies a merge-view phrase override in the unified CodeDiffView', () => {
    const { container } = render(
      withPhrases(<CodeDiffView ariaLabel="Diff" original={'a\n'} modified={'b\n'} />),
    );

    expect(views(container)[0]?.state.phrase('$ unchanged lines')).toBe('$ незмінних рядків');
  });

  it('applies the phrase override to both editors of the side-by-side CodeDiffView', () => {
    const { container } = render(
      withPhrases(
        <CodeDiffView ariaLabel="Diff" layout="side-by-side" original={'a\n'} modified={'b\n'} />,
      ),
    );

    const all = views(container);
    expect(all).toHaveLength(2);
    for (const view of all) {
      expect(view.state.phrase('Go to line')).toBe('Перейти до рядка');
    }
  });
});
