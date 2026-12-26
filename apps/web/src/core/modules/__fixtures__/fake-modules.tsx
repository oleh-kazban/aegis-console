import { useState } from 'react';

import { Route, Shield, Store, Wrench } from 'lucide-react';

import type { ServerModulesResponseDto } from '@aegis/api-contracts';
import type { ModuleManifest } from '@aegis/module-api';

import type { ModulePageDef, ModuleWeb } from '../module-web';

function manifest(id: string, en: string, uk: string): ModuleManifest {
  return {
    id,
    name: { 'en-US': en, 'uk-UA': uk },
    requires: { addons: [`${id}.pbo`] },
    mapLayerIds: [],
  };
}

/** A page that draws its own heading and remembers what it was mounted for, so a missing remount shows. */
function fakePage(name: string) {
  return function FakePage({ serverId }: { serverId: string | null }) {
    const server = serverId ?? 'no server';
    const [mountedFor] = useState(server);
    return (
      <>
        <h1>{name}</h1>
        <p>
          {name} body for {server}, mounted for {mountedFor}
        </p>
        <input aria-label={`${name} note`} />
      </>
    );
  };
}

const text = (en: string, uk: string) => ({ 'en-US': en, 'uk-UA': uk });

function page(
  id: string,
  title: ReturnType<typeof text>,
  menu?: ModulePageDef['menu'],
): ModulePageDef {
  return { id, title, Component: fakePage(title['en-US']), menu };
}

/**
 * patrol: a world item, a configuration item and a page without one; trader: world and expansion
 * items; loot: a page without a menu item; layers: no web part.
 * Specs may splice this array to get another build and must restore it.
 */
export const fakeModules: { manifest: ModuleManifest; part?: ModuleWeb }[] = [
  {
    manifest: manifest('fake-patrol', 'Patrols', 'Патрулі'),
    part: {
      pages: [
        page('routes', text('Patrol routes', 'Маршрути'), {
          section: 'world',
          label: text('Patrol menu', 'Меню патрулів'),
          icon: Shield,
        }),
        page('setup', text('Patrol setup', 'Налаштування патрулів'), {
          section: 'configuration',
          label: text('Patrol settings', 'Параметри патрулів'),
          icon: Wrench,
        }),
        page('log', text('Patrol log', 'Журнал патрулів')),
      ],
    },
  },
  {
    manifest: manifest('fake-loot', 'Loot', 'Здобич'),
    part: { pages: [page('main', text('Loot table', 'Таблиця здобичі'))] },
  },
  { manifest: manifest('fake-layers', 'Layers', 'Шари') },
  {
    manifest: manifest('fake-trader', 'Traders', 'Торговці'),
    part: {
      pages: [
        page('market', text('Trader market', 'Ринок'), {
          section: 'world',
          label: text('Trader menu', 'Меню торговців'),
          icon: Store,
        }),
        page('extra', text('Trader extra', 'Додатково'), {
          section: 'expansion',
          label: text('Trader bonus', 'Бонус торговців'),
          icon: Route,
        }),
      ],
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
