/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import * as contracts from '@aegis/api-contracts';

// R-GRD-6, TD-11 (docs-internal/product/guardrails.md): every live (SSE) event type the web listens for
// must be defined in libs/api-contracts, where event names are exported `*_EVENT` constants.
// A subscription is either an `addEventListener('<name>'` with a literal name, or a reference to a
// `*_EVENT` constant. shortcut: literal names are told apart from DOM events by the dot that every
// live event name has (`server.status.changed`, never `keydown`); revisit if that convention changes.

const webSources = import.meta.glob(
  [
    '../../**/*.{ts,tsx}',
    '!../../**/*.{test,spec,stories}.{ts,tsx}',
    '!../../**/{__tests__,__fixtures__,__mocks__}/**',
    '!../../**/*.d.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const contractEvents = new Map(
  Object.entries(contracts as Record<string, unknown>).filter(
    (entry): entry is [string, string] => /_EVENT$/.test(entry[0]) && typeof entry[1] === 'string',
  ),
);

const stripComments = (s: string): string =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('//'))
    .join('\n');

/** `file: subscription` for every live event the sources listen for that the contracts lack. */
function undefinedLiveEvents(
  sources: Record<string, string>,
  defined: Map<string, string>,
): string[] {
  const names = new Set(defined.values());
  const found: string[] = [];
  for (const [file, raw] of Object.entries(sources)) {
    const text = stripComments(raw);
    for (const match of text.matchAll(/\.addEventListener\(\s*['"`]([^'"`]+)['"`]/g)) {
      if (match[1].includes('.') && !names.has(match[1])) found.push(`${file}: '${match[1]}'`);
    }
    for (const match of text.matchAll(/\b([A-Z][A-Z0-9_]*_EVENT)\b/g)) {
      if (!defined.has(match[1])) found.push(`${file}: ${match[1]}`);
    }
  }
  return [...new Set(found)];
}

describe('R-GRD-6: web live event subscriptions match the contracts', () => {
  it('reads the event constants from the contracts and the web sources', () => {
    expect(contractEvents.get('SERVER_STATUS_CHANGED_EVENT')).toBe('server.status.changed');
    expect(Object.keys(webSources).some(p => p.endsWith('/RealtimeProvider.tsx'))).toBe(true);
    expect(Object.keys(webSources).some(p => p.endsWith('.test.ts'))).toBe(false);
  });

  it('finds no live event in apps/web that libs/api-contracts does not define', () => {
    expect(undefinedLiveEvents(webSources, contractEvents)).toEqual([]);
  });

  it('reports a literal event name the contracts do not define', () => {
    const sources = {
      'Fake.ts': "source.addEventListener('server.fake.happened', onEvent);",
    };

    expect(undefinedLiveEvents(sources, contractEvents)).toEqual([
      "Fake.ts: 'server.fake.happened'",
    ]);
  });

  it('reports an event constant the contracts do not export', () => {
    const sources = { 'Fake.tsx': 'const handlers = { [SERVER_FAKE_EVENT]: onFake };' };

    expect(undefinedLiveEvents(sources, contractEvents)).toEqual(['Fake.tsx: SERVER_FAKE_EVENT']);
  });

  it('accepts a literal name and a constant that the contracts define', () => {
    const sources = {
      'Fake.ts':
        "source.addEventListener('server.status.changed', a);\n" +
        'const handlers = { [SERVER_STOP_FAILED_EVENT]: b };',
    };

    expect(undefinedLiveEvents(sources, contractEvents)).toEqual([]);
  });

  it('ignores DOM events such as keydown', () => {
    const sources = { 'Fake.ts': "window.addEventListener('keydown', onKey);" };

    expect(undefinedLiveEvents(sources, contractEvents)).toEqual([]);
  });
});
