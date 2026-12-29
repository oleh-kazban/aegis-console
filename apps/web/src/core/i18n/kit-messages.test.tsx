import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { defaultMessages, Loader, type UiMessages, UiMessagesProvider } from '@aegis/ui';

import { restoreEnglish, switchToUkrainianTestBundle } from './__fixtures__/uk-test-bundle';
import { i18n } from './index';
import { buildKitMessages, useKitMessages } from './kit-messages';

// R-LNG-6 (docs-internal/product/translations.md): the kit messages come from the dictionary.
// Assumed contract: kit-messages.ts exports buildKitMessages(t) and useKitMessages(); the
// dictionary keys mirror the UiMessages paths under `ui.` (ui.loader.label, ui.table.columnMoved).

const UK_TEST_BUNDLE = {
  ui: {
    loader: { label: 'Завантаження...' },
    table: { columnMoved: 'Переміщено {{name}}: {{position}} з {{total}}' },
  },
};

afterEach(async () => {
  await act(async () => {
    await restoreEnglish();
  });
});

/** Swaps in UK_TEST_BUNDLE only, so other keys fall back to English (CR-8: shared fixture). */
async function switchToUkrainian() {
  await act(async () => {
    await switchToUkrainianTestBundle(UK_TEST_BUNDLE);
  });
}

/** The message tree with every function replaced by a marker, and without code editor phrases. */
function shape(value: unknown): unknown {
  if (typeof value === 'function') return 'fn';
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'phrases')
      .map(([key, child]) => [key, shape(child)]),
  );
}

describe('buildKitMessages in English (R-LNG-6)', () => {
  const english = () => buildKitMessages(i18n.t);

  it('gives every string message of the kit English defaults', () => {
    expect(shape(english())).toEqual(shape(defaultMessages));
  });

  it.each<[string, (m: UiMessages) => string]>([
    ['fileUploader.removeNamed', m => m.fileUploader.removeNamed({ name: 'mods.zip' })],
    ['notificationMenu.dismissItem', m => m.notificationMenu.dismissItem({ title: 'Saved' })],
    ['pagination.page', m => m.pagination.page({ page: 3 })],
    ['pagination.showing (empty)', m => m.pagination.showing({ from: 0, to: 0, total: 0 })],
    ['pagination.showing', m => m.pagination.showing({ from: 1, to: 25, total: 1234 })],
    ['table.reorderColumn', m => m.table.reorderColumn({ label: 'Status' })],
    ['table.columnsHidden', m => m.table.columnsHidden({ count: 2 })],
    ['table.columnMoved', m => m.table.columnMoved({ name: 'Status', position: 2, total: 5 })],
    ['tag.removeNamed', m => m.tag.removeNamed({ name: 'PvP' })],
    ['confirmation.keywordHint', m => m.confirmation.keywordHint({ keyword: 'DELETE' })],
    ['confirmation.countdown', m => m.confirmation.countdown({ label: 'Stop', seconds: 5 })],
    ['fileUploader.tooLarge', m => m.fileUploader.tooLarge({ size: '1 MB' })],
    ['fileUploader.onlyOne', m => m.fileUploader.onlyOne({ name: 'a.json' })],
    ['fileUploader.upTo', m => m.fileUploader.upTo({ size: '1 MB' })],
    ['fileUploader.selected', m => m.fileUploader.selected({ name: 'a.json' })],
    ['fileUploader.removed', m => m.fileUploader.removed({ name: 'a.json' })],
    ['tagInput.maxTags (1)', m => m.tagInput.maxTags({ count: 1 })],
    ['tagInput.maxTags (many)', m => m.tagInput.maxTags({ count: 5 })],
    ['confirmation.countdown', m => m.confirmation.countdown({ label: 'Delete', seconds: 3 })],
    ['notificationMenu.newCount (1)', m => m.notificationMenu.newCount({ count: 1 })],
    ['notificationMenu.newCount (many)', m => m.notificationMenu.newCount({ count: 12 })],
    ['notificationMenu.trigger (1)', m => m.notificationMenu.trigger({ count: 1 })],
    ['notificationMenu.trigger (many)', m => m.notificationMenu.trigger({ count: 5 })],
    ['pagination.pageOf (1 of 1)', m => m.pagination.pageOf({ page: 1, total: 1 })],
    ['pagination.pageOf', m => m.pagination.pageOf({ page: 3, total: 12 })],
    ['table.reorderHint', m => m.table.reorderHint({ label: 'Status' })],
    ['table.columnsHidden (1)', m => m.table.columnsHidden({ count: 1 })],
    ['table.columnsVisible (1 of 1)', m => m.table.columnsVisible({ visible: 1, total: 1 })],
    ['table.columnsVisible', m => m.table.columnsVisible({ visible: 3, total: 5 })],
    ['table.selected (1)', m => m.table.selected({ count: 1 })],
    ['table.selected (many)', m => m.table.selected({ count: 3 })],
    ['logViewer.newLines (1)', m => m.logViewer.newLines({ count: 1 })],
    ['logViewer.newLines (many)', m => m.logViewer.newLines({ count: 12345 })],
  ])('gives the English default for %s', (_name, call) => {
    expect(call(english())).toBe(call(defaultMessages));
  });

  // R-STR-2: the English one-form is singular.
  it('says "Maximum 1 tag allowed" for one tag', () => {
    expect(english().tagInput.maxTags({ count: 1 })).toBe('Maximum 1 tag allowed');
  });

  it('keeps every English CodeMirror phrase equal to its key (R-LNG-8)', () => {
    const phrases = (english().codeEditor as { phrases?: Record<string, string> }).phrases ?? {};

    for (const [key, value] of Object.entries(phrases)) {
      expect(value).toBe(key);
    }
    expect(phrases).toEqual({});
  });
});

describe('buildKitMessages in another language (R-LNG-6)', () => {
  it('reads string messages from the dictionary', async () => {
    await switchToUkrainian();

    expect(buildKitMessages(i18n.t).loader.label).toBe('Завантаження...');
  });

  it('interpolates function messages through i18next', async () => {
    await switchToUkrainian();

    expect(
      buildKitMessages(i18n.t).table.columnMoved({ name: 'Status', position: 2, total: 5 }),
    ).toBe('Переміщено Status: 2 з 5');
  });

  it('falls back to English for a key the language lacks', async () => {
    await switchToUkrainian();

    expect(buildKitMessages(i18n.t).modal.close).toBe('Close dialog');
  });
});

describe('useKitMessages (R-LNG-6)', () => {
  it('keeps the same messages object across renders while the language stays', () => {
    const { result, rerender } = renderHook(() => useKitMessages());
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });

  it('gives new messages when the language changes', async () => {
    const { result } = renderHook(() => useKitMessages());
    const english = result.current;

    await switchToUkrainian();

    expect(result.current).not.toBe(english);
    expect(result.current.loader.label).toBe('Завантаження...');
  });

  it('changes kit text under UiMessagesProvider when the language changes', async () => {
    function Harness() {
      return (
        <UiMessagesProvider messages={useKitMessages()}>
          <Loader />
        </UiMessagesProvider>
      );
    }
    render(<Harness />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading...');

    await switchToUkrainian();

    expect(screen.getByRole('status')).toHaveTextContent('Завантаження...');
  });
});
