import type { ModuleManifest } from '@aegis/module-api';

export const manifest: ModuleManifest = {
  id: 'expansion-ai',
  name: { 'en-US': 'Expansion AI', 'uk-UA': 'Expansion AI' },
  requires: { addons: ['ai_scripts.pbo'] },
  mapLayerIds: ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'],
};
