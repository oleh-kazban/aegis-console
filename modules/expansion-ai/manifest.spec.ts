import { describe, expect, it } from 'vitest';

import { manifest } from './manifest';

describe('expansion-ai manifest', () => {
  it('declares the id, names, required addon and owned map layers', () => {
    expect(manifest).toEqual({
      id: 'expansion-ai',
      name: { 'en-US': 'Expansion AI', 'uk-UA': 'Expansion AI' },
      requires: { addons: ['ai_scripts.pbo'] },
      mapLayerIds: ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'],
    });
  });
});
