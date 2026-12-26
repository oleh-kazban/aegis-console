import { type KeyboardEvent, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search';
import { type EditorView, type Panel, runScopeHandlers } from '@codemirror/view';
import { ChevronDown, ChevronUp, ListChecks, X } from 'lucide-react';

import { Button } from '../button';
import { Checkbox } from '../checkbox';
import { Input } from '../input';
import type { UiMessages } from '../messages';

export type SearchLabels = UiMessages['codeEditor']['search'];

type QueryPatch = Partial<
  Pick<SearchQuery, 'search' | 'replace' | 'caseSensitive' | 'regexp' | 'wholeWord'>
>;

// Not exported on its own: CodeMirror mounts it through createSearchPanel, outside React.
// eslint-disable-next-line react-refresh/only-export-components
function SearchPanelView({
  view,
  labels,
  query,
  readOnly,
}: {
  view: EditorView;
  labels: SearchLabels;
  query: SearchQuery;
  readOnly: boolean;
}) {
  const findRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    findRef.current?.focus();
    findRef.current?.select();
  }, []);

  const patch = (change: QueryPatch) => {
    const current = getSearchQuery(view.state);
    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          search: current.search,
          replace: current.replace,
          caseSensitive: current.caseSensitive,
          regexp: current.regexp,
          wholeWord: current.wholeWord,
          literal: current.literal,
          ...change,
        }),
      ),
    });
  };

  const close = () => {
    closeSearchPanel(view);
    view.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (event.target === findRef.current) {
        (event.shiftKey ? findPrevious : findNext)(view);
      } else if (event.target === replaceRef.current) {
        replaceNext(view);
      }
    } else {
      runScopeHandlers(view, event.nativeEvent, 'search-panel');
    }
  };

  const toggle = (label: string, key: 'caseSensitive' | 'regexp' | 'wholeWord') => (
    <Checkbox
      label={label}
      checked={query[key]}
      onChange={e => patch({ [key]: e.target.checked })}
    />
  );

  return (
    // The wrapper only catches key events bubbling from the controls inside it.
    <div
      role="presentation"
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-2 p-2 font-sans"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={findRef}
          // CodeMirror refocuses the element with this attribute on a repeated Ctrl+F.
          main-field="true"
          aria-label={labels.find}
          placeholder={labels.find}
          value={query.search}
          onChange={e => patch({ search: e.target.value })}
          containerClassName="min-w-40 flex-1"
        />
        <Button
          variant="ghost"
          icon={ChevronDown}
          aria-label={labels.next}
          onClick={() => findNext(view)}
        />
        <Button
          variant="ghost"
          icon={ChevronUp}
          aria-label={labels.previous}
          onClick={() => findPrevious(view)}
        />
        <Button
          variant="ghost"
          icon={ListChecks}
          aria-label={labels.all}
          onClick={() => selectMatches(view)}
        />
        {toggle(labels.matchCase, 'caseSensitive')}
        {toggle(labels.regexp, 'regexp')}
        {toggle(labels.wholeWord, 'wholeWord')}
        <Button variant="ghost" icon={X} aria-label={labels.close} onClick={close} />
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={replaceRef}
            aria-label={labels.replace}
            placeholder={labels.replace}
            value={query.replace}
            onChange={e => patch({ replace: e.target.value })}
            containerClassName="min-w-40 flex-1"
          />
          <Button variant="secondary" onClick={() => replaceNext(view)}>
            {labels.replaceOne}
          </Button>
          <Button variant="secondary" onClick={() => replaceAll(view)}>
            {labels.replaceAll}
          </Button>
        </div>
      )}
    </div>
  );
}

/** CodeMirror search panel built from the kit controls, rendered through its own React root. */
export function createSearchPanel(view: EditorView, labels: { current: SearchLabels }): Panel {
  const dom = document.createElement('div');
  dom.className = 'cm-search';
  const root = createRoot(dom);
  const render = () => {
    root.render(
      <SearchPanelView
        view={view}
        labels={labels.current}
        query={getSearchQuery(view.state)}
        readOnly={view.state.readOnly}
      />,
    );
  };
  render();
  let rendered = labels.current;
  return {
    dom,
    update(update) {
      const changed =
        !getSearchQuery(update.state).eq(getSearchQuery(update.startState)) ||
        update.state.readOnly !== update.startState.readOnly ||
        rendered !== labels.current;
      if (!changed) return;
      rendered = labels.current;
      render();
    },
    // Destroy can run inside a React commit (editor unmount); unmounting a root there is not allowed.
    destroy() {
      queueMicrotask(() => root.unmount());
    },
  };
}
