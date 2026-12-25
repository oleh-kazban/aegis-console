import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { z } from 'zod';

import {
  AuthedLayout,
  PlannedPage,
  RootErrorFallback,
  RootLayout,
  RootLoader,
  RouteErrorFallback,
} from '@aegis/web/components';

import { type AuthContextValue, Setup, SignIn } from './features/auth';
import { BackupsView } from './features/backups';
import { Dashboard } from './features/dashboard';
import { LogsView } from './features/logs';
import { MaintenanceView } from './features/maintenance';
import { ModsView } from './features/mods';
import { ModulePage, ModulesView } from './features/modules';
import { RootNotFound } from './features/not-found';
import { PlayersView } from './features/players';
import { ProfileView } from './features/profile';
import { ServerSettingsView } from './features/server-settings';
import { SteamSettingsView } from './features/steam';
import { LootHeatmapView, TacticalMapView } from './features/world';
import {
  DEFAULT_MODULE_FLAGS,
  type FeatureFlagsContextValue,
  type ModuleFlags,
  type NavigationScope,
  ROUTE_BREADCRUMBS,
  type RouteLabelKey,
} from './core';

export interface RouterContext {
  auth: AuthContextValue;
  features: FeatureFlagsContextValue;
}

export const defaultAuthContext: AuthContextValue = {
  user: null,
  isAuthenticated: false,
  login: async () => {},
  logout: async () => {},
  adoptSession: () => {},
};

export const defaultFeaturesContext: FeatureFlagsContextValue = {
  flags: DEFAULT_MODULE_FLAGS,
  isEnabled: (flag: string) => Boolean(DEFAULT_MODULE_FLAGS[flag as keyof ModuleFlags]),
};

export interface SignInSearch {
  redirect?: string;
}

const signInSearchSchema = z.object({
  redirect: z.string().optional(),
});

export interface RootSearch {
  serverId?: string;
}

export const rootSearchSchema = z.object({
  serverId: z.uuid().optional(),
});

// 1. Root route with context contract
const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: (search: Record<string, unknown>): RootSearch => rootSearchSchema.parse(search),
  component: RootLayout,
  notFoundComponent: RootNotFound,
  errorComponent: RootErrorFallback,
  pendingComponent: RootLoader,
});

// 2. Default Index Route: redirects to /dashboard
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/dashboard' });
  },
});

// 3. Guest-Only Route: /sign-in (code-split)
const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: (search: Record<string, unknown>): SignInSearch =>
    signInSearchSchema.parse(search),
  beforeLoad: ({ context }) => {
    if (context?.auth?.isAuthenticated) {
      throw redirect({ to: context.auth.user?.role === 'setup' ? '/setup' : '/dashboard' });
    }
  },
  component: SignIn,
});

// Setup-Only Route: /setup (the setup account creates the root account)
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  beforeLoad: ({ context }) => {
    const user = context?.auth?.user;
    if (!user) {
      throw redirect({ to: '/sign-in' });
    }
    if (user.role !== 'setup') {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: Setup,
});

export interface AuthedSearch {
  serverId?: string;
}

const authedSearchSchema = z.object({
  serverId: z.uuid().optional(),
});

// 4. Authenticated Layout Route: hosts persistent AppShell and guards child routes
const authedRoute = createRoute({
  id: 'authed',
  getParentRoute: () => rootRoute,
  validateSearch: (search: Record<string, unknown>): AuthedSearch =>
    authedSearchSchema.parse(search),
  beforeLoad: ({ context, location }) => {
    if (!context?.auth?.isAuthenticated) {
      throw redirect({
        to: '/sign-in',
        search: {
          redirect: location.href,
        },
      });
    }
    if (context.auth.user?.role === 'setup') {
      throw redirect({ to: '/setup' });
    }
  },
  component: AuthedLayout,
});

// 5. Protected Primary Routes
const dashboardRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/dashboard',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/dashboard'] },
  component: Dashboard,
});

const systemRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/system',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/system'] },
  component: () => <PlannedPage page="system" />,
});

const playersRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/players',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/players'] },
  component: PlayersView,
});

const modsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/mods',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/mods'] },
  beforeLoad: ({ context }) => {
    if (!context?.features?.isEnabled?.('modsManager')) {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: ModsView,
});

const maintenanceRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/maintenance',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/maintenance'] },
  component: MaintenanceView,
});

const auditRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/audit',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/audit'], scope: 'appliance' },
  component: () => <PlannedPage page="audit" />,
});

// Logs Subsystem
export interface LogsRouteSearch {
  file?: string;
}

const logsRouteSearchSchema = z.object({
  file: z.string().min(1).optional(),
});

const logsIndexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/logs',
  beforeLoad: () => {
    throw redirect({ to: '/logs/rpt' });
  },
});

const logsRptRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/logs/rpt',
  validateSearch: (search: Record<string, unknown>): LogsRouteSearch =>
    logsRouteSearchSchema.parse(search),
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/logs/rpt'] },
  component: () => <LogsView kind="rpt" />,
});

const logsAdmRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/logs/adm',
  validateSearch: (search: Record<string, unknown>): LogsRouteSearch =>
    logsRouteSearchSchema.parse(search),
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/logs/adm'] },
  component: () => <LogsView kind="adm" />,
});

const logsScriptRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/logs/script',
  validateSearch: (search: Record<string, unknown>): LogsRouteSearch =>
    logsRouteSearchSchema.parse(search),
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/logs/script'] },
  component: () => <LogsView kind="script" />,
});

const logsCrashRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/logs/crash',
  validateSearch: (search: Record<string, unknown>): LogsRouteSearch =>
    logsRouteSearchSchema.parse(search),
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/logs/crash'] },
  component: () => <LogsView kind="crash" />,
});

// World Subsystem (Gated by worldMap)
const worldIndexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/world',
  beforeLoad: () => {
    throw redirect({ to: '/world/map' });
  },
});

const worldMapRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/world/map',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/world/map'] },
  beforeLoad: ({ context }) => {
    if (!context?.features?.isEnabled?.('worldMap')) {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: TacticalMapView,
});

const worldLootRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/world/loot',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/world/loot'] },
  beforeLoad: ({ context }) => {
    if (!context?.features?.isEnabled?.('worldMap')) {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: LootHeatmapView,
});

// Economy Subsystem (Gated by economyWorkbench)
const economyIndexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/economy',
  beforeLoad: () => {
    throw redirect({ to: '/economy/types' });
  },
});

const economyTypesRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/economy/types',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/economy/types'] },
  beforeLoad: ({ context }) => {
    if (!context?.features?.isEnabled?.('economyWorkbench')) {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: () => <PlannedPage page="economyTypes" />,
});

const economySpawnsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/economy/cfgspawnabletypes',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/economy/cfgspawnabletypes'] },
  beforeLoad: ({ context }) => {
    if (!context?.features?.isEnabled?.('economyWorkbench')) {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: () => <PlannedPage page="economySpawnableTypes" />,
});

// Profile & Personal Preferences
const profileRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/profile',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/profile'], scope: 'user' },
  component: ProfileView,
});

// Settings Subsystem
const settingsIndexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings',
  beforeLoad: () => {
    throw redirect({ to: '/settings/steam' });
  },
});

const settingsServerRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/server',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/server'], scope: 'server' },
  component: ServerSettingsView,
});

const settingsSteamRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/steam',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/steam'], scope: 'appliance' },
  component: SteamSettingsView,
});

const settingsAppRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/app',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/app'], scope: 'appliance' },
  component: () => <PlannedPage page="settingsApp" />,
});

const settingsDiscordRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/discord',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/discord'], scope: 'server' },
  beforeLoad: ({ context }) => {
    if (!context?.features?.isEnabled?.('discordNotifications')) {
      throw redirect({ to: '/dashboard' });
    }
  },
  component: () => <PlannedPage page="settingsDiscord" />,
});

const settingsOperatorsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/operators',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/operators'], scope: 'appliance' },
  component: () => <PlannedPage page="settingsOperators" />,
});

const settingsAutomationRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/automation',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/automation'] },
  component: () => <PlannedPage page="settingsAutomation" />,
});

const settingsBackupsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/backups',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/backups'] },
  component: BackupsView,
});

const settingsModulesRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/settings/modules',
  staticData: { breadcrumb: ROUTE_BREADCRUMBS['/settings/modules'], scope: 'server' },
  component: ModulesView,
});

// The breadcrumb is the page's own title, so there is no static one.
const modulePageRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/modules/$moduleId/$pageId',
  component: ModulePage,
});

// A module has no page of its own: the bare address redirects.
const moduleRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/modules/$moduleId',
  component: ModulePage,
});

// 6. Construct complete route tree
const routeTree = rootRoute.addChildren([
  indexRoute,
  signInRoute,
  setupRoute,
  authedRoute.addChildren([
    dashboardRoute,
    systemRoute,
    playersRoute,
    modsRoute,
    maintenanceRoute,
    auditRoute,
    logsIndexRoute,
    logsRptRoute,
    logsAdmRoute,
    logsScriptRoute,
    logsCrashRoute,
    worldIndexRoute,
    worldMapRoute,
    worldLootRoute,
    economyIndexRoute,
    economyTypesRoute,
    economySpawnsRoute,
    profileRoute,
    settingsIndexRoute,
    settingsServerRoute,
    settingsSteamRoute,
    settingsAppRoute,
    settingsDiscordRoute,
    settingsOperatorsRoute,
    settingsAutomationRoute,
    settingsBackupsRoute,
    settingsModulesRoute,
    moduleRoute,
    modulePageRoute,
  ]),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    context: {
      auth: defaultAuthContext,
      features: defaultFeaturesContext,
    },
    defaultPreload: 'intent',
    defaultPendingComponent: RootLoader,
    defaultErrorComponent: RouteErrorFallback,
  });
}

export const router = createAppRouter();

// 7. Register router for complete type-safety across <Link /> and navigate()
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
  interface StaticDataRouteOption {
    /** Dictionary key of the page label. */
    breadcrumb?: RouteLabelKey;
    scope?: NavigationScope;
  }
}
