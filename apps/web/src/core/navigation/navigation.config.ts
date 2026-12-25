import {
  Activity,
  Bell,
  Box,
  CloudDownload,
  Cpu,
  DatabaseBackup,
  FileCode2,
  Flame,
  LayoutDashboard,
  type LucideIcon,
  MapIcon,
  Puzzle,
  ShieldCheck,
  Sliders,
  Terminal,
  User,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';

import type { ModuleFlags } from '../features/feature-flags.types';
import type { TranslationCatalog } from '../i18n/locales/en-US';

export type AppRoutePath =
  | '/dashboard'
  | '/system'
  | '/players'
  | '/mods'
  | '/maintenance'
  | '/audit'
  | '/logs/rpt'
  | '/logs/adm'
  | '/logs/script'
  | '/logs/crash'
  | '/world/map'
  | '/world/loot'
  | '/economy/types'
  | '/economy/cfgspawnabletypes'
  | '/profile'
  | '/settings/server'
  | '/settings/app'
  | '/settings/steam'
  | '/settings/discord'
  | '/settings/operators'
  | '/settings/automation'
  | '/settings/backups'
  | '/settings/modules';

export type NavigationScope = 'server' | 'appliance' | 'user';

export const APPLIANCE_ROUTE_PREFIXES: AppRoutePath[] = [
  '/settings/steam',
  '/settings/app',
  '/settings/operators',
  '/audit',
];

export const USER_ROUTE_PREFIXES: AppRoutePath[] = ['/profile'];

export function isApplianceRoute(pathname: string): boolean {
  return APPLIANCE_ROUTE_PREFIXES.some(
    route => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export function isUserRoute(pathname: string): boolean {
  return USER_ROUTE_PREFIXES.some(route => pathname === route || pathname.startsWith(`${route}/`));
}

/** True when the path is one of the app's routes (a trailing slash is ignored). */
export function isKnownRoute(pathname: string): boolean {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  // Module pages: the ids come from the build, so they are matched by shape.
  return Object.hasOwn(ROUTE_BREADCRUMBS, path) || /^\/modules\/[^/]+(\/[^/]+)?$/.test(path);
}

export function isServerRoute(pathname: string): boolean {
  return !isApplianceRoute(pathname) && !isUserRoute(pathname);
}

export function getNavigationScope(pathname: string): NavigationScope {
  if (isUserRoute(pathname)) {
    return 'user';
  }
  return isApplianceRoute(pathname) ? 'appliance' : 'server';
}

export interface RouteBreadcrumbMeta {
  breadcrumb: RouteLabelKey;
}

/** Dictionary key of each route's label; translated where it is shown (R-STR-1). */
export const ROUTE_BREADCRUMBS = {
  '/dashboard': 'shell.nav.dashboard',
  '/system': 'shell.nav.system',
  '/players': 'shell.nav.players',
  '/mods': 'shell.nav.mods',
  '/maintenance': 'shell.nav.maintenance',
  '/audit': 'shell.nav.audit',
  '/logs/rpt': 'shell.nav.logsRpt',
  '/logs/adm': 'shell.nav.logsAdm',
  '/logs/script': 'shell.nav.logsScript',
  '/logs/crash': 'shell.nav.logsCrash',
  '/world/map': 'shell.nav.worldMap',
  '/world/loot': 'shell.nav.worldLoot',
  '/economy/types': 'shell.nav.economyTypes',
  '/economy/cfgspawnabletypes': 'shell.nav.economySpawnableTypes',
  '/profile': 'shell.nav.profile',
  '/settings/server': 'shell.nav.settingsServer',
  '/settings/steam': 'shell.nav.settingsSteam',
  '/settings/app': 'shell.nav.settingsApp',
  '/settings/discord': 'shell.nav.settingsDiscord',
  '/settings/operators': 'shell.nav.settingsOperators',
  '/settings/automation': 'shell.nav.settingsAutomation',
  '/settings/backups': 'shell.nav.settingsBackups',
  '/settings/modules': 'shell.nav.settingsModules',
} as const satisfies Record<AppRoutePath, `shell.nav.${string}`>;

export type RouteLabelKey = (typeof ROUTE_BREADCRUMBS)[AppRoutePath];

export interface NavigationItemConfig {
  to: AppRoutePath;
  /** Dictionary key. */
  label: RouteLabelKey;
  icon: LucideIcon;
  featureFlag?: keyof ModuleFlags;
  /** Inert while no server is active, because the page works on one server. */
  requiresServer?: boolean;
}

export type NavigationSectionId = keyof TranslationCatalog['shell']['navSections'];

export interface NavigationSectionConfig {
  /** Also names the dictionary entry `shell.navSections.<id>` with the title and aria label. */
  id: NavigationSectionId;
  featureFlag?: keyof ModuleFlags;
  items: NavigationItemConfig[];
}

export const SERVER_NAVIGATION_SECTIONS: NavigationSectionConfig[] = [
  {
    id: 'overview',
    items: [
      {
        to: '/dashboard',
        label: ROUTE_BREADCRUMBS['/dashboard'],
        icon: LayoutDashboard,
      },
      {
        to: '/system',
        label: ROUTE_BREADCRUMBS['/system'],
        icon: Activity,
      },
    ],
  },
  {
    id: 'operations',
    items: [
      {
        to: '/players',
        label: ROUTE_BREADCRUMBS['/players'],
        icon: Users,
        requiresServer: true,
      },
      {
        to: '/mods',
        label: ROUTE_BREADCRUMBS['/mods'],
        icon: Box,
        featureFlag: 'modsManager',
        requiresServer: true,
      },
      {
        to: '/maintenance',
        label: ROUTE_BREADCRUMBS['/maintenance'],
        icon: Wrench,
        requiresServer: true,
      },
    ],
  },
  {
    id: 'observability',
    items: [
      {
        to: '/logs/rpt',
        label: ROUTE_BREADCRUMBS['/logs/rpt'],
        icon: Terminal,
        requiresServer: true,
      },
    ],
  },
  {
    id: 'world',
    featureFlag: 'worldMap',
    items: [
      {
        to: '/world/map',
        label: ROUTE_BREADCRUMBS['/world/map'],
        icon: MapIcon,
        requiresServer: true,
      },
      {
        to: '/world/loot',
        label: ROUTE_BREADCRUMBS['/world/loot'],
        icon: Flame,
        requiresServer: true,
      },
    ],
  },
  {
    id: 'configuration',
    items: [
      {
        to: '/economy/types',
        label: ROUTE_BREADCRUMBS['/economy/types'],
        icon: FileCode2,
        featureFlag: 'economyWorkbench',
        requiresServer: true,
      },
      {
        to: '/settings/server',
        label: ROUTE_BREADCRUMBS['/settings/server'],
        icon: Sliders,
      },
      {
        to: '/settings/backups',
        label: ROUTE_BREADCRUMBS['/settings/backups'],
        icon: DatabaseBackup,
        requiresServer: true,
      },
      {
        to: '/settings/discord',
        label: ROUTE_BREADCRUMBS['/settings/discord'],
        icon: Bell,
        featureFlag: 'discordNotifications',
        requiresServer: true,
      },
      {
        to: '/settings/modules',
        label: ROUTE_BREADCRUMBS['/settings/modules'],
        icon: Puzzle,
        requiresServer: true,
      },
    ],
  },
];

export const APPLIANCE_NAVIGATION_SECTIONS: NavigationSectionConfig[] = [
  {
    id: 'infrastructure',
    items: [
      {
        to: '/settings/steam',
        label: ROUTE_BREADCRUMBS['/settings/steam'],
        icon: CloudDownload,
      },
    ],
  },
  {
    id: 'appliance',
    items: [
      {
        to: '/settings/app',
        label: ROUTE_BREADCRUMBS['/settings/app'],
        icon: Cpu,
      },
      {
        to: '/settings/operators',
        label: ROUTE_BREADCRUMBS['/settings/operators'],
        icon: UserCheck,
      },
      {
        to: '/audit',
        label: ROUTE_BREADCRUMBS['/audit'],
        icon: ShieldCheck,
      },
    ],
  },
];

export const USER_NAVIGATION_SECTIONS: NavigationSectionConfig[] = [
  {
    id: 'account',
    items: [
      {
        to: '/profile',
        label: ROUTE_BREADCRUMBS['/profile'],
        icon: User,
      },
    ],
  },
];

export const NAVIGATION_SECTIONS = SERVER_NAVIGATION_SECTIONS;

export function getNavigationSections(scope: NavigationScope): NavigationSectionConfig[] {
  switch (scope) {
    case 'appliance':
      return APPLIANCE_NAVIGATION_SECTIONS;
    case 'user':
      return USER_NAVIGATION_SECTIONS;
    case 'server':
    default:
      return SERVER_NAVIGATION_SECTIONS;
  }
}
