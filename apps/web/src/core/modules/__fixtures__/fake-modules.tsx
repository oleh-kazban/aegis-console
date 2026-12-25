import { useState } from 'react';

import type { ServerModulesResponseDto } from '@aegis/api-contracts';
import type { ModuleManifest } from '@aegis/module-api';

import type { ModuleWeb } from '../module-web';

/** A page body that remembers the server it was mounted for, so a missing remount shows. */
function fakePage(title: string) {
  return function FakePage({ serverId }: { serverId: string }) {
    const [mountedFor] = useState(serverId);
    return (
      <p>
        {title} body for {serverId}, mounted for {mountedFor}
      </p>
    );
  };
}

function manifest(id: string, en: string, uk: string): ModuleManifest {
  return { id, name: { 'en-US': en, 'uk-UA': uk }, requires: { addons: [] }, mapLayerIds: [] };
}

/**
 * patrol and trader: page and menu item; loot: page only; layers: no web part.
 * Specs may splice this array to get another build and must restore it.
 */
export const fakeModules: { manifest: ModuleManifest; part?: ModuleWeb }[] = [
  {
    manifest: manifest('fake-patrol', 'Patrols', 'Патрулі'),
    part: {
      Page: fakePage('Patrol'),
      menu: { label: { 'en-US': 'Patrol menu', 'uk-UA': 'Меню патрулів' } },
    },
  },
  { manifest: manifest('fake-loot', 'Loot', 'Здобич'), part: { Page: fakePage('Loot') } },
  { manifest: manifest('fake-layers', 'Layers', 'Шари') },
  {
    manifest: manifest('fake-trader', 'Traders', 'Торговці'),
    part: {
      Page: fakePage('Trader'),
      menu: { label: { 'en-US': 'Trader menu', 'uk-UA': 'Меню торговців' } },
    },
  },
];

export const allFakeModules = [...fakeModules];

/** A module list response: every fixture module, active only when named. */
export function modulesResponse(...active: string[]): ServerModulesResponseDto {
  return {
    modules: allFakeModules.map(({ manifest: { id } }) => ({
      id,
      state: 'auto',
      detected: active.includes(id),
      active: active.includes(id),
    })),
  };
}

export function fakeServer(id: string, name: string, isDefault: boolean) {
  return {
    id,
    name,
    description: null,
    status: 'stopped' as const,
    gamePort: 2302,
    queryPort: 27016,
    rconPort: 2310,
    isDefault,
    lastExit: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}
