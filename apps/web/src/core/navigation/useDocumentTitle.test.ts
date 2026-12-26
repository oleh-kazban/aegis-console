import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDocumentTitle } from './useDocumentTitle';

const mockUseActiveServer = vi.fn();

vi.mock('../server/useActiveServer', () => ({
  useActiveServer: () => mockUseActiveServer(),
}));

const withServer = (name: string) => ({ activeServer: { id: 's1', name }, isLoading: false });
const noServer = { activeServer: null, isLoading: false };

describe('useDocumentTitle', () => {
  beforeEach(() => {
    document.title = 'Original';
    mockUseActiveServer.mockReturnValue(noServer);
  });

  it('sets "<page> · Aegis CE" when there is no active server', () => {
    renderHook(() => useDocumentTitle('Mods'));
    expect(document.title).toBe('Mods · Aegis CE');
  });

  it('includes the active server name', () => {
    mockUseActiveServer.mockReturnValue(withServer('Chernarus'));
    renderHook(() => useDocumentTitle('Mods'));
    expect(document.title).toBe('Mods · Chernarus · Aegis CE');
  });

  it('sets "Aegis CE" when called without a page', () => {
    renderHook(() => useDocumentTitle());
    expect(document.title).toBe('Aegis CE');
  });

  it('restores the previous title on unmount', () => {
    const { unmount } = renderHook(() => useDocumentTitle('Mods'));
    expect(document.title).toBe('Mods · Aegis CE');
    unmount();
    expect(document.title).toBe('Original');
  });

  it('updates the title when the active server changes', () => {
    mockUseActiveServer.mockReturnValue(withServer('Chernarus'));
    const { rerender } = renderHook(() => useDocumentTitle('Mods'));
    expect(document.title).toBe('Mods · Chernarus · Aegis CE');

    mockUseActiveServer.mockReturnValue(withServer('Livonia'));
    rerender();
    expect(document.title).toBe('Mods · Livonia · Aegis CE');

    mockUseActiveServer.mockReturnValue(noServer);
    rerender();
    expect(document.title).toBe('Mods · Aegis CE');
  });

  it('updates the title when the page changes', () => {
    const { rerender } = renderHook(({ page }) => useDocumentTitle(page), {
      initialProps: { page: 'Mods' },
    });
    rerender({ page: 'Players' });
    expect(document.title).toBe('Players · Aegis CE');
  });
});
