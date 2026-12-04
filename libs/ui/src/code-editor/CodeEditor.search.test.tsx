/// <reference types="vite/client" />
import { getSearchQuery } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { defaultMessages, UiMessagesProvider } from '../messages';

import { CodeEditor } from './CodeEditor';

// R-EDT-1 (TD-UI-060): the search panel is built from the kit Input, Checkbox and Button.
// Assumed message keys: messages.codeEditor.search.{find, replace, next, previous, all,
// matchCase, regexp, wholeWord, replaceOne, replaceAll, close}.

const themeSources = import.meta.glob('./aegis-theme.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const rangeProto = Range.prototype as Partial<
  Pick<Range, 'getClientRects' | 'getBoundingClientRect'>
>;
const original = {
  getClientRects: rangeProto.getClientRects,
  getBoundingClientRect: rangeProto.getBoundingClientRect,
};
beforeAll(() => {
  rangeProto.getClientRects = () => [] as unknown as DOMRectList;
  rangeProto.getBoundingClientRect = () => new DOMRect();
});
afterAll(() => {
  rangeProto.getClientRects = original.getClientRects;
  rangeProto.getBoundingClientRect = original.getBoundingClientRect;
});

const GERMAN = { codeEditor: { search: { find: 'Suchen', next: 'Naechster Treffer' } } };

function setup(messages?: object) {
  const editor = <CodeEditor id="cfg" ariaLabel="Config" value="foo bar foo baz foo" />;
  const utils = render(
    messages ? (
      <UiMessagesProvider messages={messages as never}>{editor}</UiMessagesProvider>
    ) : (
      editor
    ),
  );
  const dom = utils.container.querySelector<HTMLElement>('.cm-editor');
  const view = dom ? EditorView.findFromDOM(dom) : null;
  if (!view) throw new Error('EditorView not found');
  return { ...utils, view };
}

function openSearch(view: EditorView) {
  act(() => {
    view.focus();
  });
  fireEvent.keyDown(view.contentDOM, { key: 'f', code: 'KeyF', ctrlKey: true });
}

const selected = (view: EditorView) =>
  view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);

describe('CodeEditor search panel (R-EDT-1)', () => {
  it('has English defaults for every search label', () => {
    expect(defaultMessages.codeEditor.search).toMatchObject({
      find: 'Find',
      replace: 'Replace',
      next: 'Next match',
      previous: 'Previous match',
      all: 'Select all matches',
      matchCase: 'Match case',
      regexp: 'Regular expression',
      wholeWord: 'Whole word',
      replaceOne: 'Replace',
      replaceAll: 'Replace all',
      close: 'Close search',
    });
  });

  it('opens on Ctrl+F with a find input named from messages', async () => {
    const { view } = setup();
    openSearch(view);
    expect(await screen.findByRole('textbox', { name: 'Find' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Replace' })).toBeInTheDocument();
    for (const name of ['Match case', 'Regular expression', 'Whole word']) {
      expect(screen.getByRole('checkbox', { name })).toBeInTheDocument();
    }
    for (const name of [
      'Next match',
      'Previous match',
      'Select all matches',
      'Replace all',
      'Close search',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('renders kit 36px controls', async () => {
    const { view } = setup();
    openSearch(view);
    const find = await screen.findByRole('textbox', { name: 'Find' });
    expect(find.closest('.h-9')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Next match' })).toHaveClass('h-9');
    expect(screen.getByRole('button', { name: 'Close search' })).toHaveClass('h-9');
  });

  it('sets the search query while typing and moves the selection with Next match', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await screen.findByRole('textbox', { name: 'Find' }), 'foo');
    expect(getSearchQuery(view.state).search).toBe('foo');

    await user.click(screen.getByRole('button', { name: 'Next match' }));
    const first = view.state.selection.main.from;
    expect(selected(view)).toBe('foo');
    await user.click(screen.getByRole('button', { name: 'Next match' }));
    expect(view.state.selection.main.from).toBeGreaterThan(first);
  });

  it('selects every match with Select all matches', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await screen.findByRole('textbox', { name: 'Find' }), 'foo');
    await user.click(screen.getByRole('button', { name: 'Select all matches' }));
    expect(view.state.selection.ranges).toHaveLength(3);
  });

  it('closes on Escape and returns focus to the editor', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await screen.findByRole('textbox', { name: 'Find' }), '{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Find' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(view.contentDOM);
  });

  it('closes with the close button', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.click(await screen.findByRole('button', { name: 'Close search' }));
    expect(screen.queryByRole('textbox', { name: 'Find' })).not.toBeInTheDocument();
  });

  it('takes labels from the provider the editor is rendered under', async () => {
    const { view } = setup(GERMAN);
    openSearch(view);
    expect(await screen.findByRole('textbox', { name: 'Suchen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Naechster Treffer' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Find' })).not.toBeInTheDocument();
  });
});

describe('CodeEditor search panel actions (R-EDT-1)', () => {
  const findInput = () => screen.findByRole('textbox', { name: 'Find' });

  it('Enter in the find field goes to the next match, Shift+Enter to the previous', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await findInput(), 'foo{Enter}');
    const first = view.state.selection.main.from;
    await user.keyboard('{Enter}');
    const second = view.state.selection.main.from;
    expect(second).toBeGreaterThan(first);
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(view.state.selection.main.from).toBe(first);
  });

  it('Enter in the replace field replaces one match', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await findInput(), 'foo{Enter}');
    await user.type(screen.getByRole('textbox', { name: 'Replace' }), 'X{Enter}');
    expect(getSearchQuery(view.state).replace).toBe('X');
    expect(view.state.doc.toString()).toBe('X bar foo baz foo');
  });

  it('the Replace button replaces one and Replace all replaces every match', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await findInput(), 'foo');
    await user.type(screen.getByRole('textbox', { name: 'Replace' }), 'X');
    await user.click(screen.getByRole('button', { name: 'Next match' }));
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(view.state.doc.toString()).toBe('X bar foo baz foo');
    await user.click(screen.getByRole('button', { name: 'Replace all' }));
    expect(view.state.doc.toString()).toBe('X bar X baz X');
  });

  it('Previous match moves the selection back', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await user.type(await findInput(), 'foo');
    await user.click(screen.getByRole('button', { name: 'Next match' }));
    await user.click(screen.getByRole('button', { name: 'Next match' }));
    const second = view.state.selection.main.from;
    await user.click(screen.getByRole('button', { name: 'Previous match' }));
    expect(view.state.selection.main.from).toBeLessThan(second);
  });

  it.each([
    ['Match case', 'caseSensitive'],
    ['Regular expression', 'regexp'],
    ['Whole word', 'wholeWord'],
  ] as const)('the %s checkbox updates the query', async (name, key) => {
    const user = userEvent.setup();
    const { view } = setup();
    openSearch(view);
    await findInput();
    expect(getSearchQuery(view.state)[key]).toBe(false);
    await user.click(screen.getByRole('checkbox', { name }));
    expect(getSearchQuery(view.state)[key]).toBe(true);
    await user.click(screen.getByRole('checkbox', { name }));
    expect(getSearchQuery(view.state)[key]).toBe(false);
  });

  it('hides the replace row in a read-only editor', async () => {
    const utils = render(<CodeEditor id="ro" ariaLabel="Config" value="foo bar" readOnly />);
    const dom = utils.container.querySelector<HTMLElement>('.cm-editor');
    const view = dom ? EditorView.findFromDOM(dom) : null;
    if (!view) throw new Error('EditorView not found');
    openSearch(view);
    expect(await findInput()).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Replace' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replace all' })).not.toBeInTheDocument();
  });

  it('removes the panel when the editor unmounts', async () => {
    const { view, unmount, container } = setup();
    openSearch(view);
    await findInput();
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('.cm-search')).toBeNull();
  });
});

describe('aegis-theme source (R-EDT-1)', () => {
  const source = themeSources['./aegis-theme.ts'];

  it.each(['12px', '6px', '3px', '0.6em', "'1.6'"])('has no %s literal', literal => {
    expect(source).not.toContain(literal);
  });

  it('uses semantic status tokens, not bare danger/warning', () => {
    expect(source).toMatch(/--color-status-(danger|warning)/);
    expect(source).not.toMatch(/var\(--color-(danger|warning)\)/);
  });
});

describe('CodeEditor search panel review fixes (CR-3, CR-4, CR-5)', () => {
  const viewOf = (container: HTMLElement): EditorView => {
    const dom = container.querySelector<HTMLElement>('.cm-editor');
    const view = dom ? EditorView.findFromDOM(dom) : null;
    if (!view) throw new Error('EditorView not found');
    return view;
  };

  it('re-renders an open panel with new labels when the provider messages change', async () => {
    const editor = <CodeEditor id="cfg" ariaLabel="Config" value="foo" />;
    const { container, rerender } = render(
      <UiMessagesProvider messages={{} as never}>{editor}</UiMessagesProvider>,
    );
    openSearch(viewOf(container));
    expect(await screen.findByRole('textbox', { name: 'Find' })).toBeInTheDocument();
    rerender(<UiMessagesProvider messages={GERMAN as never}>{editor}</UiMessagesProvider>);
    expect(await screen.findByRole('textbox', { name: 'Suchen' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Find' })).not.toBeInTheDocument();
  });

  it('hides and shows the replace row of an open panel when readOnly toggles', async () => {
    const { container, rerender } = render(<CodeEditor id="cfg" ariaLabel="Config" value="foo" />);
    openSearch(viewOf(container));
    expect(await screen.findByRole('textbox', { name: 'Replace' })).toBeInTheDocument();
    rerender(<CodeEditor id="cfg" ariaLabel="Config" value="foo" readOnly />);
    expect(await screen.findByRole('textbox', { name: 'Find' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Replace' })).not.toBeInTheDocument();
    rerender(<CodeEditor id="cfg" ariaLabel="Config" value="foo" />);
    expect(await screen.findByRole('textbox', { name: 'Replace' })).toBeInTheDocument();
  });

  it.each(['Match case', 'Regular expression', 'Whole word'])(
    'Enter on the %s checkbox does not replace text',
    async name => {
      const user = userEvent.setup();
      const { view } = setup();
      openSearch(view);
      await user.type(await screen.findByRole('textbox', { name: 'Find' }), 'foo');
      await user.type(screen.getByRole('textbox', { name: 'Replace' }), 'X');
      await user.click(screen.getByRole('button', { name: 'Next match' }));
      act(() => screen.getByRole('checkbox', { name }).focus());
      await user.keyboard('{Enter}');
      expect(view.state.doc.toString()).toBe('foo bar foo baz foo');
    },
  );

  it('a second Ctrl+F moves focus back to the find field', async () => {
    const { view } = setup();
    openSearch(view);
    const find = await screen.findByRole('textbox', { name: 'Find' });
    act(() => view.focus());
    expect(document.activeElement).toBe(view.contentDOM);
    fireEvent.keyDown(view.contentDOM, { key: 'f', code: 'KeyF', ctrlKey: true });
    expect(document.activeElement).toBe(find);
  });
});
