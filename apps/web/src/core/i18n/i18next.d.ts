import type { ModuleMessages } from '@aegis/module-api';

import type { TranslationCatalog } from './locales/en-US';

import 'i18next';

// R-STR-3: keys are typed from the en-US catalogue, so a missing or misspelled key fails typecheck.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: TranslationCatalog } & ModuleMessages;
  }
}
