import { describe, expect, it } from 'vitest';

import { createAppRouter } from '../../router';
import { DEFAULT_MODULE_FLAGS } from '../features/feature-flags.types';
import { i18n } from '../i18n';

import {
  APPLIANCE_NAVIGATION_SECTIONS,
  type AppRoutePath,
  getNavigationScope,
  getNavigationSections,
  isApplianceRoute,
  isKnownRoute,
  isServerRoute,
  isUserRoute,
  NAVIGATION_SECTIONS,
  ROUTE_BREADCRUMBS,
  SERVER_NAVIGATION_SECTIONS,
  USER_NAVIGATION_SECTIONS,
} from './navigation.config';

interface InspectableRouteNode {
  id?: string;
  options?: {
    path?: string;
    component?: unknown;
    staticData?: {
      breadcrumb?: string;
    };
  };
  children?: InspectableRouteNode[];
}

function getAuthedChildRoutes(): InspectableRouteNode[] {
  const router = createAppRouter();
  const topRoutes = (router.routeTree.children ?? []) as InspectableRouteNode[];
  const authedNode = topRoutes.find(route => route.id === '/authed');
  return authedNode?.children ?? [];
}

const isModulePath = (path?: string) => Boolean(path?.startsWith('/modules/'));

describe('Navigation & Breadcrumb Manifest (ARCH-01 Zero Drift)', () => {
  it('ensures every item in NAVIGATION_SECTIONS references a valid ROUTE_BREADCRUMBS key with matching label', () => {
    const seenSectionIds = new Set<string>();
    const seenPaths = new Set<string>();

    for (const section of NAVIGATION_SECTIONS) {
      expect(seenSectionIds.has(section.id)).toBe(false);
      seenSectionIds.add(section.id);
      // The World section holds module items only.
      expect(section.items.length > 0 || section.id === 'world').toBe(true);

      for (const item of section.items) {
        expect(seenPaths.has(item.to)).toBe(false);
        seenPaths.add(item.to);
        expect(item.to in ROUTE_BREADCRUMBS).toBe(true);
        expect(item.label).toBe(ROUTE_BREADCRUMBS[item.to]);
      }
    }
  });

  it('ensures every non-redirect leaf route under authedRoute carries staticData.breadcrumb matching ROUTE_BREADCRUMBS', () => {
    const authedChildren = getAuthedChildRoutes();
    // A module page takes its breadcrumb from the module, so it has no static one.
    const leafRoutes = authedChildren.filter(
      route => Boolean(route.options?.component) && !isModulePath(route.options?.path),
    );

    expect(leafRoutes.length).toBeGreaterThan(0);

    for (const route of leafRoutes) {
      const path = route.options?.path as AppRoutePath | undefined;
      expect(path).toBeDefined();
      expect(path! in ROUTE_BREADCRUMBS).toBe(true);
      expect(route.options?.staticData?.breadcrumb).toBe(ROUTE_BREADCRUMBS[path!]);
    }
  });

  it('ensures every key in ROUTE_BREADCRUMBS corresponds to an active leaf route in router.tsx with zero dead routes', () => {
    const authedChildren = getAuthedChildRoutes();
    const leafRoutePaths = new Set(
      authedChildren
        .filter(route => Boolean(route.options?.component))
        .filter(route => !isModulePath(route.options?.path))
        .map(route => route.options?.path),
    );

    const manifestPaths = Object.keys(ROUTE_BREADCRUMBS);
    expect(leafRoutePaths.size).toBe(manifestPaths.length);

    for (const path of manifestPaths) {
      expect(leafRoutePaths.has(path)).toBe(true);
    }

    expect(manifestPaths).toContain('/logs/crash');
  });

  it('correctly classifies appliance routes and navigation scope', () => {
    expect(isApplianceRoute('/settings/steam')).toBe(true);
    expect(isApplianceRoute('/settings/operators')).toBe(true);
    expect(isApplianceRoute('/audit')).toBe(true);
    expect(isApplianceRoute('/audit/details')).toBe(true);

    expect(isApplianceRoute('/dashboard')).toBe(false);
    expect(isApplianceRoute('/settings/server')).toBe(false);
    expect(isApplianceRoute('/players')).toBe(false);
    expect(isApplianceRoute('/profile')).toBe(false);

    expect(isUserRoute('/profile')).toBe(true);
    expect(isUserRoute('/profile/details')).toBe(true);
    expect(isUserRoute('/dashboard')).toBe(false);

    expect(isServerRoute('/dashboard')).toBe(true);
    expect(isServerRoute('/settings/server')).toBe(true);
    expect(isServerRoute('/settings/steam')).toBe(false);
    expect(isServerRoute('/profile')).toBe(false);

    expect(isKnownRoute('/dashboard')).toBe(true);
    expect(isKnownRoute('/settings/steam')).toBe(true);
    expect(isKnownRoute('/mods/')).toBe(true);
    expect(isKnownRoute('/no-such-page')).toBe(false);
    expect(isKnownRoute('/mods/unknown')).toBe(false);
    // Any module id keeps ?serverId; the page decides what to do with it.
    expect(isKnownRoute('/modules/some-id')).toBe(true);
    expect(isKnownRoute('/modules/some-id/')).toBe(true);
    expect(isKnownRoute('/modules')).toBe(false);
    expect(isKnownRoute('/modules/some-id/page')).toBe(true);
    expect(isKnownRoute('/modules/some-id/page/')).toBe(true);
    expect(isKnownRoute('/modules/some-id/page/deeper')).toBe(false);

    expect(getNavigationScope('/settings/steam')).toBe('appliance');
    expect(getNavigationScope('/profile')).toBe('user');
    expect(getNavigationScope('/dashboard')).toBe('server');

    expect(getNavigationSections('appliance')).toBe(APPLIANCE_NAVIGATION_SECTIONS);
    expect(getNavigationSections('user')).toBe(USER_NAVIGATION_SECTIONS);
    expect(getNavigationSections('server')).toBe(SERVER_NAVIGATION_SECTIONS);
  });

  it('ensures every item in USER_NAVIGATION_SECTIONS references a valid ROUTE_BREADCRUMBS key with matching label', () => {
    const seenSectionIds = new Set<string>();
    const seenPaths = new Set<string>();

    for (const section of USER_NAVIGATION_SECTIONS) {
      expect(seenSectionIds.has(section.id)).toBe(false);
      seenSectionIds.add(section.id);
      expect(section.items.length).toBeGreaterThan(0);

      for (const item of section.items) {
        expect(seenPaths.has(item.to)).toBe(false);
        seenPaths.add(item.to);
        expect(item.to in ROUTE_BREADCRUMBS).toBe(true);
        expect(item.label).toBe(ROUTE_BREADCRUMBS[item.to]);
      }
    }
  });

  it('ensures every item in APPLIANCE_NAVIGATION_SECTIONS references a valid ROUTE_BREADCRUMBS key with matching label', () => {
    const seenSectionIds = new Set<string>();
    const seenPaths = new Set<string>();

    for (const section of APPLIANCE_NAVIGATION_SECTIONS) {
      expect(seenSectionIds.has(section.id)).toBe(false);
      seenSectionIds.add(section.id);
      expect(section.items.length).toBeGreaterThan(0);

      for (const item of section.items) {
        expect(seenPaths.has(item.to)).toBe(false);
        seenPaths.add(item.to);
        expect(item.to in ROUTE_BREADCRUMBS).toBe(true);
        expect(item.label).toBe(ROUTE_BREADCRUMBS[item.to]);
      }
    }
  });

  it.each([
    '/system',
    '/economy',
    '/economy/types',
    '/economy/cfgspawnabletypes',
    '/settings/discord',
    '/settings/app',
    '/settings/automation',
  ])('does not know the removed address %s, so no ?serverId is added to it', path => {
    expect(isKnownRoute(path)).toBe(false);
  });

  it('lists exactly the core server, appliance and user menu items', () => {
    const paths = (sections: typeof NAVIGATION_SECTIONS) =>
      sections.flatMap(section => section.items).map(item => item.to);

    expect(paths(SERVER_NAVIGATION_SECTIONS)).toEqual([
      '/dashboard',
      '/players',
      '/mods',
      '/maintenance',
      '/logs/rpt',
      '/settings/server',
      '/settings/backups',
      '/settings/modules',
    ]);
    expect(paths(APPLIANCE_NAVIGATION_SECTIONS)).toEqual([
      '/settings/steam',
      '/settings/operators',
      '/audit',
    ]);
    expect(paths(USER_NAVIGATION_SECTIONS)).toEqual(['/profile']);
  });

  it.each(['en-US', 'uk-UA'])('has no strings for the removed pages (%s)', async language => {
    await i18n.changeLanguage(language);
    const removed = [
      'shell.nav.system',
      'shell.nav.economyTypes',
      'shell.nav.economySpawnableTypes',
      'shell.nav.settingsDiscord',
      'shell.nav.settingsApp',
      'shell.nav.settingsAutomation',
      'shell.placeholder',
      'shell.placeholder.pages.audit',
      'shell.placeholder.pages.system',
      'shell.placeholder.pages.economyTypes',
      'shell.placeholder.pages.economySpawnableTypes',
      'shell.placeholder.pages.settingsDiscord',
    ];

    expect(removed.filter(key => i18n.exists(key, { returnObjects: true }))).toEqual([]);
    // Guards the check above against a wrong key format.
    expect(i18n.exists('shell.nav.dashboard')).toBe(true);
    await i18n.changeLanguage('en-US');
  });

  it('marks operators and the audit log as root only (audit AC-14)', () => {
    const rootOnly = APPLIANCE_NAVIGATION_SECTIONS.flatMap(section => section.items)
      .filter(item => item.rootOnly)
      .map(item => item.to);

    expect(rootOnly).toEqual(['/settings/operators', '/audit']);
  });

  it('has no feature flag for a removed page', () => {
    expect(Object.keys(DEFAULT_MODULE_FLAGS).sort()).toEqual([
      'combatForensics',
      'modsManager',
      'multiServerFleet',
    ]);
  });

  it('marks exactly the six server pages as requiring a server', () => {
    const required = SERVER_NAVIGATION_SECTIONS.flatMap(section => section.items)
      .filter(item => item.requiresServer)
      .map(item => item.to);

    expect(required).toEqual([
      '/players',
      '/mods',
      '/maintenance',
      '/logs/rpt',
      '/settings/backups',
      '/settings/modules',
    ]);
  });
});
