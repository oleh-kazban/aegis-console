import { Flame, Map } from 'lucide-react';

import type { ModulePageDef } from '@aegis/module-api/web';

import { worldEnUS } from './locales/en-US';
import { worldUkUA } from './locales/uk-UA';
import { LootHeatmapView } from './views/LootHeatmapView';
import { TacticalMapView } from './views/TacticalMapView';

export { messages } from './messages';

const text = (read: (dictionary: typeof worldEnUS) => string) => ({
  'en-US': read(worldEnUS),
  'uk-UA': read(worldUkUA),
});

export const pages: readonly ModulePageDef[] = [
  {
    id: 'map',
    title: text(d => d.nav.map),
    Component: TacticalMapView,
    menu: { section: 'world', label: text(d => d.nav.map), icon: Map },
  },
  {
    id: 'loot',
    title: text(d => d.nav.loot),
    Component: LootHeatmapView,
    menu: { section: 'world', label: text(d => d.nav.loot), icon: Flame },
  },
];
