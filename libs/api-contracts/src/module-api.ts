/** What a module under `modules/` declares about itself in its `manifest.ts`. */
export type ModuleManifest = {
  id: string;
  nameKey: string;
  requires: { addons: string[] };
  mapLayerIds: string[];
};
