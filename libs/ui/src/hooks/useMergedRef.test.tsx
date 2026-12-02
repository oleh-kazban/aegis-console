import { createRef, type Ref } from 'react';

import { render, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useMergedRef } from './useMergedRef';

function Target({ refs }: { refs: (Ref<HTMLDivElement> | undefined)[] }) {
  const merged = useMergedRef<HTMLDivElement>(...refs);
  return <div ref={merged} data-testid="target" />;
}

describe('useMergedRef', () => {
  it('assigns the element to an object ref', () => {
    const objectRef = createRef<HTMLDivElement>();
    render(<Target refs={[objectRef]} />);
    expect(objectRef.current).toBeInstanceOf(HTMLDivElement);
  });

  it('calls a function ref with the element', () => {
    const fnRef = vi.fn();
    render(<Target refs={[fnRef]} />);
    expect(fnRef).toHaveBeenCalledWith(expect.any(HTMLDivElement));
  });

  it('assigns the same element to every ref, mixing function, object and undefined', () => {
    const objectRef = createRef<HTMLDivElement>();
    const fnRef = vi.fn();
    const { getByTestId } = render(<Target refs={[objectRef, undefined, fnRef]} />);
    const el = getByTestId('target');
    expect(objectRef.current).toBe(el);
    expect(fnRef).toHaveBeenCalledWith(el);
  });

  it('accepts no refs at all', () => {
    expect(() => render(<Target refs={[]} />)).not.toThrow();
  });

  it('nulls object refs and calls function refs with null on unmount', () => {
    const objectRef = createRef<HTMLDivElement>();
    const fnRef = vi.fn();
    const { unmount } = render(<Target refs={[objectRef, fnRef]} />);
    unmount();
    expect(objectRef.current).toBeNull();
    expect(fnRef).toHaveBeenLastCalledWith(null);
  });

  it('keeps the same callback identity while the refs are unchanged', () => {
    const objectRef = createRef<HTMLDivElement>();
    const fnRef = vi.fn();
    const { result, rerender } = renderHook(() => useMergedRef(objectRef, fnRef, undefined));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('returns a new callback when a ref changes', () => {
    const a = createRef<HTMLDivElement>();
    const b = createRef<HTMLDivElement>();
    const { result, rerender } = renderHook(({ r }) => useMergedRef(r), {
      initialProps: { r: a },
    });
    const first = result.current;
    rerender({ r: b });
    expect(result.current).not.toBe(first);
  });

  it('moves the element to the new ref when a ref changes', () => {
    const a = createRef<HTMLDivElement>();
    const b = createRef<HTMLDivElement>();
    const { rerender } = render(<Target refs={[a]} />);
    expect(a.current).toBeInstanceOf(HTMLDivElement);
    rerender(<Target refs={[b]} />);
    expect(a.current).toBeNull();
    expect(b.current).toBeInstanceOf(HTMLDivElement);
  });
});
