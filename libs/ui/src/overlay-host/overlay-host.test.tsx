import { useState } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Modal } from '../modal';
import modalSource from '../modal/Modal.tsx?raw';
import { PopupSurface } from '../popup/PopupSurface';
import { showToast } from '../toast/toast.utils';
import { Toaster } from '../toast/Toaster';

import { registerModalHost, useOverlayHost } from './index';

// R-TOP-1, R-TOP-2 (docs-internal/product/overlays-and-modals.md, part B).
// Contract: `registerModalHost(el)` returns an unregister function; `useOverlayHost()` returns the
// last registered (topmost) modal dialog, else document.body. `Modal` registers its <dialog> on mount.

function Probe({ onHost }: { onHost: (host: HTMLElement) => void }) {
  onHost(useOverlayHost());
  return null;
}

function Stack({ onHost }: { onHost: (host: HTMLElement) => void }) {
  const [showFirst, setShowFirst] = useState(true);
  const [showSecond, setShowSecond] = useState(false);
  return (
    <>
      <Probe onHost={onHost} />
      <button type="button" onClick={() => setShowSecond(true)}>
        open second
      </button>
      <button type="button" onClick={() => setShowSecond(false)}>
        close second
      </button>
      <button type="button" onClick={() => setShowFirst(false)}>
        close first
      </button>
      {showFirst && <Modal title="First" onClose={vi.fn()} className="first" />}
      {showSecond && <Modal title="Second" onClose={vi.fn()} className="second" />}
    </>
  );
}

const click = (container: HTMLElement, name: string) =>
  act(() => {
    [...container.querySelectorAll('button')].find(b => b.textContent === name)?.click();
  });

describe('overlay host', () => {
  it('is document.body when no modal is open', () => {
    const { result } = renderHook(() => useOverlayHost());
    expect(result.current).toBe(document.body);
  });

  it('is the dialog element while a Modal is mounted', () => {
    let host: HTMLElement | null = null;
    render(
      <>
        <Probe onHost={h => (host = h)} />
        <Modal title="Only" onClose={vi.fn()} />
      </>,
    );
    expect(host).toBeInstanceOf(HTMLDialogElement);
    expect(host).toBe(document.querySelector('dialog'));
  });

  it('is the topmost dialog with two stacked Modals and falls back one level at a time', () => {
    let host: HTMLElement | null = null;
    const { container } = render(<Stack onHost={h => (host = h)} />);
    const first = document.querySelector('dialog.first');
    expect(host).toBe(first);

    click(container, 'open second');
    expect(host).toBe(document.querySelector('dialog.second'));
    expect(host).not.toBe(first);

    click(container, 'close second');
    expect(host).toBe(first);

    click(container, 'close first');
    expect(host).toBe(document.body);
  });

  it('falls back to document.body after the last Modal unmounts', () => {
    let host: HTMLElement | null = null;
    const { rerender } = render(
      <>
        <Probe onHost={h => (host = h)} />
        <Modal title="Gone soon" onClose={vi.fn()} />
      </>,
    );
    expect(host).toBeInstanceOf(HTMLDialogElement);

    rerender(<Probe onHost={h => (host = h)} />);
    expect(host).toBe(document.body);
  });

  it('registerModalHost makes the element the host and its unregister function removes it', () => {
    const el = document.createElement('dialog');
    document.body.appendChild(el);
    const { result } = renderHook(() => useOverlayHost());
    expect(result.current).toBe(document.body);

    let unregister = () => {};
    act(() => {
      unregister = registerModalHost(el);
    });
    expect(result.current).toBe(el);

    act(() => unregister());
    expect(result.current).toBe(document.body);
    el.remove();
  });
});

// CR-5: nested and sibling ordering, host changes.
describe('overlay host ordering (CR-5)', () => {
  const dialogs = () => {
    const outer = document.createElement('dialog');
    const inner = document.createElement('dialog');
    outer.appendChild(inner);
    document.body.appendChild(outer);
    return { outer, inner };
  };

  it('a sibling registered later wins, in either registration order', () => {
    const a = document.createElement('dialog');
    const b = document.createElement('dialog');
    document.body.append(a, b);
    const { result } = renderHook(() => useOverlayHost());
    let offs: (() => void)[] = [];
    act(() => {
      offs = [registerModalHost(a), registerModalHost(b)];
    });
    expect(result.current).toBe(b);
    act(() => offs.forEach(off => off()));
    act(() => {
      offs = [registerModalHost(b), registerModalHost(a)];
    });
    expect(result.current).toBe(a);
    act(() => offs.forEach(off => off()));
    a.remove();
    b.remove();
  });

  it.each([
    ['inner first, then outer', true],
    ['outer first, then inner', false],
  ])('a nested dialog wins over its parent regardless of order (%s)', (_, innerFirst) => {
    const { outer, inner } = dialogs();
    const { result } = renderHook(() => useOverlayHost());
    let offs: (() => void)[] = [];
    act(() => {
      offs = innerFirst
        ? [registerModalHost(inner), registerModalHost(outer)]
        : [registerModalHost(outer), registerModalHost(inner)];
    });
    expect(result.current).toBe(inner);
    act(() => offs.forEach(off => off()));
    outer.remove();
  });

  it('a Modal rendered in the children of another Modal is the host', () => {
    let host: HTMLElement | null = null;
    render(
      <>
        <Probe onHost={h => (host = h)} />
        <Modal title="Outer" onClose={vi.fn()} className="outer">
          <Modal title="Inner" onClose={vi.fn()} className="inner" />
        </Modal>
      </>,
    );
    expect(host).toBe(document.querySelector('dialog.inner'));
  });
});

// CR-1: the host switches in a layout effect, so nothing is left in a removed dialog.
describe('overlay host on Modal unmount (CR-1)', () => {
  it('moves a toast and a popup into body when the Modal unmounts, without throwing', () => {
    const { rerender } = render(
      <>
        <Modal title="Host" onClose={vi.fn()} />
        <Toaster />
        <PopupSurface role="listbox">x</PopupSurface>
      </>,
    );
    act(() => {
      showToast.error('Disk full');
    });
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    expect(dialog).toContainElement(screen.getByRole('alert'));

    act(() => {
      rerender(
        <>
          <Toaster />
          <PopupSurface role="listbox">x</PopupSurface>
        </>,
      );
    });

    expect(dialog.isConnected).toBe(false);
    for (const el of [screen.getByRole('alert'), screen.getByRole('listbox')]) {
      expect(el.isConnected).toBe(true);
      expect(dialog.contains(el)).toBe(false);
      expect(el.closest('dialog')).toBeNull();
    }
  });

  it('Modal registers its host in a layout effect, not a passive one', () => {
    const src = modalSource;
    expect(src).toMatch(/useLayoutEffect\(\s*\(\)\s*=>\s*\{[^]*?registerModalHost/);
    expect(src).not.toMatch(/useEffect\(\s*\(\)\s*=>\s*\{[^]*?registerModalHost/);
  });
});
