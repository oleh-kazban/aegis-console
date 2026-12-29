/// <reference types="vite/client" />
import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defaultMessages, UiMessagesProvider } from '../messages';

import { detectLogSeverity } from './logSeverity';
import { LOG_ROW_HEIGHT, LogViewer } from './LogViewer';

// Part D: R-LOG-1 (TD-UI-063), R-LOG-2 (TD-UI-064), R-LOG-3 (TD-UI-065).
// Assumed: messages.logViewer.followingPaused ('Following paused'); the status shows it once.

const sources = import.meta.glob('./*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const VIEWPORT = 480;
const positions = new WeakMap<Element, number>();
const isLog = (el: Element) => el.getAttribute('role') === 'log';
const content = (el: HTMLElement) =>
  Number.parseFloat((el.firstElementChild as HTMLElement | null)?.style.height ?? '0') || 0;
const saved = {
  clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight'),
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
  scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
};
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return isLog(this) ? VIEWPORT : 0;
    },
  });
  Object.defineProperty(Element.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return isLog(this) ? Math.max(content(this), VIEWPORT) : 0;
    },
  });
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get(this: HTMLElement) {
      return positions.get(this) ?? 0;
    },
    set(this: HTMLElement, value: number) {
      const max = isLog(this) ? Math.max(0, content(this) - VIEWPORT) : 0;
      positions.set(this, Math.min(Math.max(0, value), max));
    },
  });
});
afterAll(() => {
  if (saved.clientHeight)
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', saved.clientHeight);
  if (saved.scrollHeight)
    Object.defineProperty(Element.prototype, 'scrollHeight', saved.scrollHeight);
  if (saved.scrollTop) Object.defineProperty(Element.prototype, 'scrollTop', saved.scrollTop);
});

const makeLines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`);
const log = () => screen.getByRole('log');
const scrollTo = (top: number) => {
  log().scrollTop = top;
  fireEvent.scroll(log());
};

describe('LogViewer live region (R-LOG-1)', () => {
  it('has an English default for the paused announcement', () => {
    expect(defaultMessages.logViewer.followingPaused).toBe('Following paused');
  });

  it('announces the pause once and does not change per incoming line', () => {
    const { rerender } = render(<LogViewer lines={makeLines(1_000)} ariaLabel="Log" />);
    scrollTo(0);
    const status = screen.getByRole('status');
    const before = status.textContent;
    expect(before).toMatch(/Following paused/);
    expect(before).not.toMatch(/\d/);

    rerender(<LogViewer lines={makeLines(1_010)} ariaLabel="Log" />);
    expect(screen.getByRole('status').textContent).toBe(before);
  });

  it('still shows the new-line count on the visible Jump to latest button', () => {
    const { rerender } = render(<LogViewer lines={makeLines(1_000)} ariaLabel="Log" />);
    scrollTo(0);
    rerender(<LogViewer lines={makeLines(1_010)} ariaLabel="Log" />);
    expect(screen.getByRole('button', { name: '10 new · Jump to latest' })).toBeInTheDocument();
  });

  it('clears the status or says Following when following resumes', () => {
    render(<LogViewer lines={makeLines(1_000)} ariaLabel="Log" />);
    scrollTo(0);
    scrollTo(1_000 * LOG_ROW_HEIGHT);
    expect(screen.getByRole('status').textContent).toMatch(/^(Following)?$/);
  });

  it('takes the announcement from the messages provider', () => {
    const messages = { logViewer: { followingPaused: 'Folgen pausiert' } };
    render(
      <UiMessagesProvider messages={messages as never}>
        <LogViewer lines={makeLines(1_000)} ariaLabel="Log" />
      </UiMessagesProvider>,
    );
    scrollTo(0);
    expect(screen.getByRole('status')).toHaveTextContent('Folgen pausiert');
  });
});

describe('LogViewer documentation (R-LOG-2)', () => {
  it('documents the windowing limit and Ctrl+A', () => {
    const text = `${sources['./LogViewer.tsx']}\n${sources['./LogViewer.types.ts']}`;
    expect(text).toMatch(/windowing/i);
    expect(text).toContain('Ctrl+A');
  });
});

describe('LogViewer props and tokens (R-LOG-3)', () => {
  it('names the region with ariaLabel', () => {
    render(<LogViewer lines={makeLines(2)} ariaLabel="RPT log" />);
    expect(log()).toHaveAccessibleName('RPT log');
  });

  it('shows emptyText when there are no lines', () => {
    render(<LogViewer lines={[]} ariaLabel="Log" emptyText="Nothing yet" />);
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
  });

  it('accepts a numeric height in px', () => {
    render(<LogViewer lines={makeLines(2)} ariaLabel="Log" height={200} />);
    expect(log()).toHaveStyle({ height: '200px' });
  });

  it.each(['100%', '60vh'])('accepts the CSS height %s', height => {
    render(<LogViewer lines={makeLines(2)} ariaLabel="Log" height={height} />);
    expect(log().style.height).toBe(height);
  });

  it('reads semantic status tokens for severity colours', () => {
    for (const name of ['./LogViewer.tsx', './logSeverity.ts']) {
      expect(sources[name]).not.toMatch(/var\(--color-(danger|warning)\)/);
    }
    expect(sources['./LogViewer.tsx']).toMatch(/--color-status-danger/);
    expect(sources['./LogViewer.tsx']).toMatch(/--color-status-warning/);
  });
});

describe('detectLogSeverity anchoring (R-LOG-3)', () => {
  it.each([
    ['player Error joined', null],
    ['ERROR: cannot load', 'error'],
    ['12:03:11.123 | ERROR | x', 'error'],
    ['12:03:11 Error: x', 'error'],
    ['WARNING: x', 'warning'],
    ['12:00:00 Warning: y', 'warning'],
    ['plain line', null],
  ] as const)('%s → %s', (line, severity) => {
    expect(detectLogSeverity(line)).toBe(severity);
  });
});

describe('detectLogSeverity whole-word error keywords (owner decision)', () => {
  // 'No crash here' is an edge: the whole word crash counts, so it is an error.
  it.each([
    ['Unhandled exception in thread', 'error'],
    ['Server crashed: access violation', 'error'],
    ['Fatal error: out of memory', 'error'],
    ['No crash here', 'error'],
    ['the process crashes often', 'error'],
    ['player Error joined', null],
    ['crashlytics ok', null],
  ] as const)('%s → %s', (line, severity) => {
    expect(detectLogSeverity(line)).toBe(severity);
  });
});

describe('detectLogSeverity script lines with a clock prefix (CR-1)', () => {
  it.each([
    ['12:03:11.123 SCRIPT    (E): x', 'error'],
    ['12:03:11 SCRIPT (W): y', 'warning'],
  ] as const)('%s is %s', (line, severity) => {
    expect(detectLogSeverity(line)).toBe(severity);
  });
});

// CR-1, R-LNG-7 (docs-internal/product/translations.md): the unseen counter follows the document language.
describe('LogViewer unseen counter language (CR-1)', () => {
  afterEach(() => {
    document.documentElement.lang = '';
  });

  it('formats the unseen count in the document language', () => {
    document.documentElement.lang = 'uk-UA';
    const { rerender } = render(<LogViewer lines={makeLines(1_000)} ariaLabel="Log" />);
    scrollTo(0);

    rerender(<LogViewer lines={makeLines(13_345)} ariaLabel="Log" />);

    expect(screen.getByRole('button', { name: /Jump to latest/ }).textContent).toContain(
      (12345).toLocaleString('uk-UA'),
    );
  });
});

// R-LNG-6 (docs-internal/product/translations.md): the jump button text comes from the dictionary.
describe('LogViewer jump button messages', () => {
  const messages = {
    logViewer: {
      jumpToLatest: 'До останніх',
      newLines: ({ count }: { count: number }) => `Нових: ${count}`,
    },
  };

  it('takes the jump label and the new-line count from the messages provider', () => {
    const { rerender } = render(
      <UiMessagesProvider messages={messages}>
        <LogViewer lines={makeLines(1_000)} ariaLabel="Log" />
      </UiMessagesProvider>,
    );
    scrollTo(0);
    expect(screen.getByRole('button', { name: 'До останніх' })).toBeInTheDocument();

    rerender(
      <UiMessagesProvider messages={messages}>
        <LogViewer lines={makeLines(1_010)} ariaLabel="Log" />
      </UiMessagesProvider>,
    );
    expect(screen.getByRole('button', { name: 'Нових: 10' })).toBeInTheDocument();
  });
});
