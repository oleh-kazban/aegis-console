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

export function findPage(moduleId: string, pageId: string) {
  return findModule(moduleId)?.part?.pages?.find(page => page.id === pageId);
}

/** The page title for `/modules/<id>/<page>`, when the build has that page. */
export function modulePageName(pathname: string, language: string): string | undefined {
  const [, moduleId, pageId] = /^\/modules\/([^/]+)\/([^/]+)\/?$/.exec(pathname) ?? [];
  const page = pageId ? findPage(moduleId, pageId) : undefined;
  return page && localized(page.title, language);
}

/** Menu items of the modules that are active on the server, in build-list then page order. */
export function moduleMenuItems(data: ServerModulesResponseDto | undefined, language: string) {
  const active = new Set(data?.modules.filter(item => item.active).map(item => item.id));
  return modules.flatMap(({ manifest, part }) =>
    (active.has(manifest.id) ? (part?.pages ?? []) : []).flatMap(({ id, menu }) =>
      menu
        ? [
            {
              section: menu.section,
              to: `/modules/${manifest.id}/${id}`,
              label: localized(menu.label, language),
              icon: menu.icon,
              requiresServer: true,
            },
          ]
        : [],
    ),
  );
}
