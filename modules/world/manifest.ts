import type { ModuleManifest } from '@aegis/module-api';

export const manifest: ModuleManifest = {
  id: 'world',
  name: { 'en-US': 'World map', 'uk-UA': 'Мапа світу' },
  requires: { addons: [] },
  mapLayerIds: [],
  dataFolder: 'maps',
};
