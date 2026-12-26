import type { ComponentType } from 'react';

import type { LucideIcon } from 'lucide-react';

import type { LocalizedText, UkDictionary } from '@aegis/module-api';

export type ModulePageDef = {
  /** `^[a-z0-9-]+$`; the page address is `/modules/<module id>/<page id>`. */
  id: string;
  /** Breadcrumb and tab title. */
  title: LocalizedText;
  /** Draws its own container and header. `serverId` is null when no server is registered. */
  Component: ComponentType<{ serverId: string | null }>;
  menu?: {
    section: 'overview' | 'world' | 'configuration' | 'expansion';
    label: LocalizedText;
    icon: LucideIcon;
  };
};

declare const checked: unique symbol;

/** Only `defineMessages` returns it, so the completeness check cannot be skipped. */
export type ModuleDictionaries = {
  readonly 'en-US': object;
  readonly 'uk-UA': object;
  readonly [checked]: true;
};

type CodeEntry = { title: string } & (
  { description: string } | { description_one: string; description_other: string }
);

/** The index signature admits the module's other texts. */
type Messages = {
  errors?: Record<string, CodeEntry>;
  notifications?: Record<string, CodeEntry>;
  [key: string]: unknown;
};

export function defineMessages<T extends Messages>(
  en: T,
  uk: UkDictionary<NoInfer<T>>,
): ModuleDictionaries {
  return { 'en-US': en, 'uk-UA': uk } as unknown as ModuleDictionaries;
}

/** What a module's `web/index.ts(x)` exports. The generated module file checks the shape. */
export type ModuleWeb = {
  pages?: readonly ModulePageDef[];
  messages?: ModuleDictionaries;
};
