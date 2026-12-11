import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HERO_NAMES, shuffle, useHeroImage } from './use-hero-image';

describe('useHeroImage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows every picture once, one per minute, before repeating', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useHeroImage());
    const seen = [result.current];

    for (let i = 1; i < HERO_NAMES.length; i++) {
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      seen.push(result.current);
    }

    expect([...seen].sort()).toEqual(
      HERO_NAMES.map(name => `/assets/images/hero/${name}.webp`).sort(),
    );
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(seen[0]);
  });

  it('shuffles without losing or repeating items', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(shuffle([1, 2, 3, 4])).toEqual([2, 3, 4, 1]);
    vi.restoreAllMocks();
  });

  it('has a wide and a phone file for every picture', () => {
    const files = Object.keys(import.meta.glob('../../../public/assets/images/hero/*.webp')).map(
      path => path.replace('../../../public/assets/images/hero/', '').replace('.webp', ''),
    );
    const expected = HERO_NAMES.flatMap(name => [name, `${name}-mobile`]);
    expect(expected.sort()).toEqual(files.sort());
  });

  it('uses the phone file on narrow screens', () => {
    vi.mocked(window.matchMedia).mockImplementationOnce(
      query =>
        ({
          matches: true,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    const { result } = renderHook(() => useHeroImage());
    expect(result.current).toMatch(/-mobile\.webp$/);
  });
});
