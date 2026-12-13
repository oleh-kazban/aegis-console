import i18n from 'i18next';

import { type AppLocale, SUPPORTED_LOCALES } from '@aegis/api-contracts';
import type { SelectOption } from '@aegis/ui';

/** Each language is named in its own language, never translated. */
export const LANGUAGE_OPTIONS: SelectOption<AppLocale>[] = [
  { value: 'en-US', label: 'English' },
  { value: 'uk-UA', label: 'Українська' },
];

export const LANGUAGE_STORAGE_KEY = 'dsm_locale';

const FALLBACK_LANGUAGE: AppLocale = 'en-US';

function asSupported(value: string | null | undefined): AppLocale | null {
  return SUPPORTED_LOCALES.find(locale => locale === value) ?? null;
}

/** Matches a browser language by its language part, so `uk` and `uk-ua` give `uk-UA`. */
function matchBrowserLanguage(value: string): AppLocale | null {
  const part = value.split('-')[0]?.toLowerCase();
  return SUPPORTED_LOCALES.find(locale => locale.split('-')[0] === part) ?? null;
}

export interface LanguageSources {
  profile?: string | null;
  stored?: string | null;
  browser?: readonly string[];
}

/** R-LNG-2: the profile locale, the browser copy, the browser language, English. */
export function resolveLanguage({ profile, stored, browser = [] }: LanguageSources): AppLocale {
  const fromBrowser = browser.map(matchBrowserLanguage).find(locale => locale !== null);
  return asSupported(profile) ?? asSupported(stored) ?? fromBrowser ?? FALLBACK_LANGUAGE;
}

export function readStoredLanguage(): AppLocale | null {
  try {
    return asSupported(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredLanguage(locale: AppLocale): void {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
  } catch {
    // Storage can be blocked; the language still applies to this tab.
  }
}

export function initialLanguage(): AppLocale {
  return resolveLanguage({
    stored: readStoredLanguage(),
    browser: typeof navigator === 'undefined' ? [] : navigator.languages,
  });
}

export async function applyLanguage(locale: AppLocale): Promise<void> {
  writeStoredLanguage(locale);
  document.documentElement.lang = locale;
  await i18n.changeLanguage(locale);
}
