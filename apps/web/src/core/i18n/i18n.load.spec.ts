import { afterEach, describe, expect, it, vi } from 'vitest';

import { LANGUAGE_STORAGE_KEY } from './language';

// R-LNG-2, R-LNG-5 (docs-internal/product/translations.md): the language picked when the app loads.
// Loads a fresh copy of the i18n module on a fresh i18next instance, so the module-load path
// runs inside the test (i18next is an external dependency that vi.resetModules does not reload).

async function loadFreshI18n() {
  vi.resetModules();
  vi.doMock('i18next', async () => {
    const actual = await vi.importActual<typeof import('i18next')>('i18next');
    return { ...actual, default: actual.createInstance() };
  });
  const { i18n } = await import('./i18n');
  return i18n;
}

describe('i18n module load (R-LNG-2, R-LNG-5)', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.doUnmock('i18next');
    vi.resetModules();
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('starts in Ukrainian for a browser that prefers uk', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);

    const i18n = await loadFreshI18n();

    expect(i18n.language).toBe('uk-UA');
    expect(document.documentElement.lang).toBe('uk-UA');
  });

  it('starts in the stored language over an English browser', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'uk-UA');

    const i18n = await loadFreshI18n();

    expect(i18n.language).toBe('uk-UA');
    expect(document.documentElement.lang).toBe('uk-UA');
  });

  it('starts in English for an English browser with nothing stored', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);

    const i18n = await loadFreshI18n();

    expect(i18n.language).toBe('en-US');
    expect(document.documentElement.lang).toBe('en-US');
  });
});
