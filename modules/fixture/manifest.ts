import type { ModuleManifest } from '@aegis/module-api';

/** Proves the module entry points. The default build list does not name it. */
export const manifest: ModuleManifest = {
  id: 'fixture',
  name: { 'en-US': 'Fixture', 'uk-UA': 'Тестовий модуль' },
  requires: { addons: [] },
  mapLayerIds: [],
};
