import { describe, expect, it } from 'vitest';

import { manifest } from './manifest';

describe('expansion-ai manifest', () => {
  it('declares the id, name key, required addon and owned map layers', () => {
    expect(manifest).toEqual({
      id: 'expansion-ai',
      nameKey: 'modules.expansionAi.name',
      requires: { addons: ['ai_scripts.pbo'] },
      mapLayerIds: ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'],
    });
  });
});
