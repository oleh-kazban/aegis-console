export type LocalizedText = Record<'en-US' | 'uk-UA', string>;

/** What a module under `modules/` declares about itself in its `manifest.ts`. */
export type ModuleManifest = {
  id: string;
  name: LocalizedText;
  requires: { addons: string[] };
  mapLayerIds: string[];
};
