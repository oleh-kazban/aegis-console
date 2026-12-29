import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applyLanguage,
  i18n,
  initialLanguage,
  LANGUAGE_STORAGE_KEY,
  readStoredLanguage,
  resolveLanguage,
  resources,
} from './index';

// R-LNG-2, R-LNG-5 (docs-internal/product/translations.md, part A).
// Assumed contract: language.ts exports LANGUAGE_STORAGE_KEY, resolveLanguage, readStoredLanguage,
// applyLanguage and initialLanguage, all re-exported from the i18n index.

afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage('en-US');
  document.documentElement.lang = '';
  window.localStorage.clear();
});

describe('LANGUAGE_STORAGE_KEY', () => {
  it('is dsm_locale', () => {
    expect(LANGUAGE_STORAGE_KEY).toBe('dsm_locale');
  });
});

describe('resources', () => {
  it('has a uk-UA entry next to en-US', () => {
    expect(Object.keys(resources).sort()).toEqual(['en-US', 'uk-UA']);
  });
});

describe('resolveLanguage (R-LNG-2)', () => {
  it('uses the profile locale first', () => {
    expect(resolveLanguage({ profile: 'uk-UA', stored: 'en-US', browser: ['en-US'] })).toBe(
      'uk-UA',
    );
  });

  it('uses the profile locale even when the browser copy is Ukrainian', () => {
    expect(resolveLanguage({ profile: 'en-US', stored: 'uk-UA', browser: ['uk'] })).toBe('en-US');
  });

  it('uses the browser copy when the profile has no locale', () => {
    expect(resolveLanguage({ profile: null, stored: 'uk-UA', browser: ['en-US'] })).toBe('uk-UA');
  });

  it('skips an unsupported profile locale and uses the browser copy', () => {
    expect(resolveLanguage({ profile: 'de-DE', stored: 'uk-UA', browser: ['en-US'] })).toBe(
      'uk-UA',
    );
  });

  it('skips an unsupported browser copy and uses the browser language', () => {
    expect(resolveLanguage({ stored: 'de-DE', browser: ['uk-UA'] })).toBe('uk-UA');
  });

  it.each([['uk'], ['uk-UA'], ['uk-ua'], ['UK']])(
    'matches the browser language %s by its language part to uk-UA',
    browserLanguage => {
      expect(resolveLanguage({ browser: [browserLanguage] })).toBe('uk-UA');
    },
  );

  it.each([['en-GB'], ['en'], ['en-US']])('matches the browser language %s to en-US', lang => {
    expect(resolveLanguage({ stored: null, browser: [lang] })).toBe('en-US');
  });

  it('skips unsupported browser languages and uses the first supported one', () => {
    expect(resolveLanguage({ browser: ['de-DE', 'fr', 'uk', 'en-US'] })).toBe('uk-UA');
  });

  it('keeps the browser order between supported languages', () => {
    expect(resolveLanguage({ browser: ['en-GB', 'uk-UA'] })).toBe('en-US');
  });

  it('falls back to English when no browser language is supported', () => {
    expect(resolveLanguage({ browser: ['de-DE', 'pl'] })).toBe('en-US');
  });

  it('falls back to English when nothing is known', () => {
    expect(resolveLanguage({})).toBe('en-US');
    expect(resolveLanguage({ profile: null, stored: null, browser: [] })).toBe('en-US');
  });

  it('falls back to English for empty strings', () => {
    expect(resolveLanguage({ profile: '', stored: '', browser: [''] })).toBe('en-US');
  });
});

describe('applyLanguage (R-LNG-3, R-LNG-5)', () => {
  it('switches i18next to the language', async () => {
    await applyLanguage('uk-UA');

    expect(i18n.language).toBe('uk-UA');
  });

  it('keeps a browser copy that readStoredLanguage returns', async () => {
    await applyLanguage('uk-UA');

    expect(readStoredLanguage()).toBe('uk-UA');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).not.toBeNull();
  });

  it('sets the document lang attribute', async () => {
    await applyLanguage('uk-UA');

    expect(document.documentElement.lang).toBe('uk-UA');
  });

  it('switches back to English, updating the copy and lang', async () => {
    await applyLanguage('uk-UA');

    await applyLanguage('en-US');

    expect(i18n.language).toBe('en-US');
    expect(readStoredLanguage()).toBe('en-US');
    expect(document.documentElement.lang).toBe('en-US');
  });
});

describe('readStoredLanguage', () => {
  it('returns null when no language was saved', () => {
    expect(readStoredLanguage()).toBeNull();
  });

  it('returns null when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(readStoredLanguage()).toBeNull();
  });
});

describe('initialLanguage (R-LNG-2, D3)', () => {
  it('uses the browser copy before the browser language', async () => {
    await applyLanguage('uk-UA');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);

    expect(initialLanguage()).toBe('uk-UA');
  });

  it('uses a Ukrainian browser language when nothing is saved', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk', 'en-US']);

    expect(initialLanguage()).toBe('uk-UA');
  });

  it('uses English for an unsupported browser language', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);

    expect(initialLanguage()).toBe('en-US');
  });
});
