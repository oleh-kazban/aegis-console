import { i18n } from '../i18n';
import { ukUATranslations } from '../locales/uk-UA';

// Test helpers: merge a small uk-UA bundle over the real one, then put the real one back.
// Callers wrap the language switch in `act` when React components are mounted.

// i18next keeps the init resources by reference and a deep merge mutates them, so keep a
// snapshot of the real dictionary taken before any test bundle is merged.
const REAL_UK_UA: unknown = structuredClone(ukUATranslations);

/** Merges `bundle` into the uk-UA resources and switches the language to uk-UA. */
export async function switchToUkrainianTestBundle(bundle: object): Promise<void> {
  i18n.addResourceBundle('uk-UA', 'translation', bundle, true, true);
  await i18n.changeLanguage('uk-UA');
}

/** Switches back to en-US and replaces the uk-UA resources with the real dictionary. */
export async function restoreEnglish(): Promise<void> {
  await i18n.changeLanguage('en-US');
  i18n.removeResourceBundle('uk-UA', 'translation');
  // i18next copies the bundle on add, so the snapshot stays clean for the next test.
  i18n.addResourceBundle('uk-UA', 'translation', REAL_UK_UA);
}
