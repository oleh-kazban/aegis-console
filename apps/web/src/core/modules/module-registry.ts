import { Blocks } from 'lucide-react';

import type { ServerModulesResponseDto } from '@aegis/api-contracts';
import type { LocalizedText } from '@aegis/module-api';

import { modules } from '../../modules.generated';

export function localized(text: LocalizedText, language: string): string {
  return language === 'uk-UA' ? text['uk-UA'] : text['en-US'];
}

export function hasModules(): boolean {
  return modules.length > 0;
}

export function findModule(id: string) {
  return modules.find(entry => entry.manifest.id === id);
}

/** The module name for `/modules/<id>`, when that module has a page. */
export function modulePageName(pathname: string, language: string): string | undefined {
  const id = /^\/modules\/([^/]+)\/?$/.exec(pathname)?.[1];
  const entry = id ? findModule(id) : undefined;
  return entry?.part?.Page ? localized(entry.manifest.name, language) : undefined;
}

/** Menu items of the modules that are active on the server, in build-list order. */
export function expansionItems(data: ServerModulesResponseDto | undefined, language: string) {
  const active = new Set(data?.modules.filter(item => item.active).map(item => item.id));
  return modules.flatMap(({ manifest, part }) =>
    part?.menu && active.has(manifest.id)
      ? [
          {
            to: `/modules/${manifest.id}`,
            label: localized(part.menu.label, language),
            icon: Blocks,
            requiresServer: true,
          },
        ]
      : [],
  );
}
