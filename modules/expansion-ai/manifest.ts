import type { ModuleManifest } from '@aegis/module-api';

export const manifest: ModuleManifest = {
  id: 'expansion-ai',
  nameKey: 'modules.expansionAi.name',
  requires: { addons: ['ai_scripts.pbo'] },
  mapLayerIds: ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'],
};
