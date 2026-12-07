import type { TranslationCatalog } from './en-US';

type DeepPartial<T> = T extends string ? T : { [K in keyof T]?: DeepPartial<T[K]> };

// Filled in part C (R-UK-1); missing keys fall back to en-US.
export const ukUATranslations: DeepPartial<TranslationCatalog> = {};
