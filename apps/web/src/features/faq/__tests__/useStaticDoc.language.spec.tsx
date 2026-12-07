import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { i18n } from '@aegis/web/core/i18n';
import { restoreEnglish } from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { fetchStaticDoc, useStaticDoc } from '../useStaticDoc';

// R-STR-1 for the FAQ content: a non-English language reads /assets/content/<language>/<slug>.md
// and falls back to the English file when the translated one answers 404.

function response(status: number, body = '') {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    text: async () => body,
  };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await act(async () => {
    await restoreEnglish();
  });
});

describe('fetchStaticDoc with a language', () => {
  it('reads the Ukrainian file for uk-UA', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, '# ЧаПи'));
    vi.stubGlobal('fetch', fetchMock);

    const content = await fetchStaticDoc('faq', 'uk-UA');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/assets/content/uk-UA/faq.md');
    expect(content).toBe('# ЧаПи');
  });

  it('falls back to the English file when the Ukrainian one answers 404', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(404))
      .mockResolvedValueOnce(response(200, '# FAQ'));
    vi.stubGlobal('fetch', fetchMock);

    const content = await fetchStaticDoc('faq', 'uk-UA');

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/assets/content/uk-UA/faq.md');
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/assets/content/faq.md');
    expect(content).toBe('# FAQ');
  });

  it('fails without a fallback when the Ukrainian file answers 500', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(500));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchStaticDoc('faq', 'uk-UA')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads the English file directly for en-US', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, '# FAQ'));
    vi.stubGlobal('fetch', fetchMock);

    const content = await fetchStaticDoc('faq', 'en-US');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/assets/content/faq.md');
    expect(content).toBe('# FAQ');
  });
});

describe('useStaticDoc with a language', () => {
  it('fetches the document of the current language and keys the cache by it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, '# ЧаПи'));
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => {
      await i18n.changeLanguage('uk-UA');
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useStaticDoc('faq'), { wrapper });

    await waitFor(() => expect(result.current.data).toBe('# ЧаПи'));
    expect(fetchMock).toHaveBeenCalledWith('/assets/content/uk-UA/faq.md');
    const keys = queryClient
      .getQueryCache()
      .getAll()
      .map(query => query.queryKey);
    expect(keys).toEqual([expect.arrayContaining(['faq', 'uk-UA'])]);
    queryClient.clear();
  });
});
