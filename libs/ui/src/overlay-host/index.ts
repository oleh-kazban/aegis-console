import { useSyncExternalStore } from 'react';

// Open native modals in registration order; the last one is topmost. A native modal makes
// everything outside it inert, so overlays must render inside it to stay usable.
// Client-only: the kit never renders on the server, so `document.body` is read without a guard.
let hosts: HTMLElement[] = [];
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(listener => listener());

export function registerModalHost(el: HTMLElement): () => void {
  // Child effects run before parent effects, so a modal rendered inside another one registers
  // first: put the parent below the dialogs nested in it.
  const nested = hosts.findIndex(host => el.contains(host));
  hosts = nested < 0 ? [...hosts, el] : [...hosts.slice(0, nested), el, ...hosts.slice(nested)];
  emit();
  return () => {
    hosts = hosts.filter(host => host !== el);
    emit();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = (): HTMLElement | null => hosts.at(-1) ?? null;

/** The element overlays portal into: the topmost open Modal dialog, else the document body. */
export function useOverlayHost(): HTMLElement {
  const modal = useSyncExternalStore(subscribe, getSnapshot, () => null);
  return modal ?? document.body;
}
