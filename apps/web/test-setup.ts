import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

import { registerWebModules } from './src/core/modules/register-modules';

import '@testing-library/jest-dom/vitest';
// Start i18n once so components rendered alone get the real dictionary.
import './src/core/i18n';

// The listed modules register as in the app, so a bad page id or a taken code fails here too.
// importActual: a plain import would cache the list and defeat the specs that mock it.
const { modules } =
  await vi.importActual<typeof import('./src/modules.generated')>('./src/modules.generated');
registerWebModules(modules);

// The first test that loads the lazy code editor can take over a second on a busy CI runner.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

// Polyfill ResizeObserver for JSDOM
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
window.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

// Polyfill HTMLDialogElement modal methods
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, returnValue?: string) {
    this.open = false;
    if (returnValue !== undefined) {
      this.returnValue = returnValue;
    }
    this.dispatchEvent(new Event('close'));
  };
}

// Polyfill scrollIntoView and scrollTo
window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.scrollTo = vi.fn();

// Polyfill matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
