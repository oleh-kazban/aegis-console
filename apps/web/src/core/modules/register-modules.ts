import type { ModuleManifest } from '@aegis/module-api';

import { registerModuleMessages } from '../i18n/i18n';

import type { ModuleWeb } from './module-web';

const PAGE_ID = /^[a-z0-9-]+$/;

/** Checks the pages of the built modules and adds their dictionaries. Called once, before render. */
export function registerWebModules(
  modules: readonly { manifest: ModuleManifest; part?: ModuleWeb }[],
): void {
  for (const { manifest, part } of modules) {
    // The core dictionary namespace.
    if (manifest.id === 'translation') {
      throw new Error(`Module "${manifest.id}" cannot use a reserved id.`);
    }
    const seen = new Set<string>();
    for (const { id } of part?.pages ?? []) {
      if (!PAGE_ID.test(id) || seen.has(id)) {
        throw new Error(`Module "${manifest.id}" has a bad or repeated page id "${id}".`);
      }
      seen.add(id);
    }
    if (part?.messages) registerModuleMessages(manifest.id, part.messages);
  }
}
