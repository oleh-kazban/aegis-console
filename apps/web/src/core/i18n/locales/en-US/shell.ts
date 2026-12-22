// English strings for the shell area (R13 part B): layout, navigation, route pages, core forms.
export const shellEnUS = {
  nav: {
    dashboard: 'Dashboard',
    system: 'System telemetry',
    players: 'Players',
    mods: 'Mods',
    maintenance: 'Maintenance',
    audit: 'Audit log',
    logsRpt: 'Server logs',
    logsAdm: 'Administration logs',
    logsScript: 'Script logs',
    logsCrash: 'Crash logs',
    worldMap: 'Tactical map',
    worldLoot: 'Loot heatmap',
    economyTypes: 'Types workbench',
    economySpawnableTypes: 'Spawnable types',
    profile: 'Operator profile',
    settingsServer: 'Server settings',
    settingsSteam: 'Steam CMD & Workshop',
    settingsApp: 'Appliance settings',
    settingsDiscord: 'Discord webhooks',
    settingsOperators: 'Console operators',
    settingsAutomation: 'Automation & watchdog',
    settingsBackups: 'Backups & retention',
  },
  navSections: {
    overview: { title: 'Overview', ariaLabel: 'Overview Navigation' },
    operations: { title: 'Operations', ariaLabel: 'Operations Navigation' },
    observability: { title: 'Observability', ariaLabel: 'Observability Navigation' },
    world: { title: 'World', ariaLabel: 'World Navigation' },
    configuration: { title: 'Configuration', ariaLabel: 'Configuration Navigation' },
    infrastructure: { title: 'Infrastructure', ariaLabel: 'Infrastructure Navigation' },
    appliance: { title: 'Appliance', ariaLabel: 'Appliance Navigation' },
    account: { title: 'Account', ariaLabel: 'Account Navigation' },
  },
  sidebar: {
    backToServerConsole: 'Back to server console',
    operatorScope: 'Operator Scope',
    consoleScope: 'Console Scope',
    serverConsole: 'Server Console',
    guideTitle: 'Operations Guide',
    guideText: 'DayZ dedicated server control plane & diagnostic telemetry.',
    noServerReason: 'Register a server to use these pages',
    loadFailedReason: 'Servers could not be loaded, so these pages are unavailable',
    mobileNavigation: 'Mobile Navigation',
    primaryNavigation: 'Primary Navigation',
    homeLink: 'Aegis Console Dashboard',
    logoSubtitle: 'CONSOLE',
    closeNavigation: 'Close navigation',
  },
  header: {
    workspace: 'Workspace',
    servers: 'Servers',
    settings: 'Settings',
    applianceAdministration: 'Appliance Administration',
    applianceAdministrationLabel: 'Appliance administration',
    breadcrumb: 'Breadcrumb',
    toggleNavigation: 'Toggle navigation menu',
    help: 'Documentation and help',
    notificationsEmpty: 'No notifications yet',
    notificationsEmptyDescription: 'Server alerts and operation updates will appear here',
    operatorFallback: 'Operator',
    greeting: {
      title: 'Welcome to Aegis Console, {{name}}',
      description: 'Review the operator FAQ for server controls, mod keys, and troubleshooting.',
      action: 'Open FAQ',
    },
  },
  serverSelector: {
    select: 'Select DayZ server instance',
    noServer: 'No server registered',
    loadFailed: 'Could not load servers',
    status: 'Status: {{status}}.',
    statusWithExit: 'Status: {{status}}. {{exit}}.',
    instances: 'Server instances',
    filter: 'Filter servers...',
    noMatches: 'No servers found',
    port: 'Port: {{port}}',
    addServer: 'Add new server',
  },
  userProfile: {
    viewProfile: 'View profile & preferences',
    signOut: 'Sign out',
    roles: {
      root: 'Root',
      admin: 'Administrator',
      setup: 'Setup',
    },
  },
  emptyServers: {
    title: 'No DayZ Servers Registered',
    description:
      'Your Aegis control plane is initialized with zero servers. Register your first DayZ Dedicated Server instance to manage missions, ports, mods, and supervise execution.',
    addServer: 'Add DayZ Server',
  },
  connection: {
    reconnecting: 'Reconnecting…',
    lost: 'Connection lost',
  },
  tasks: {
    indicatorLabel: '{{count}} background task(s) running',
    runningCount: '{{count}} running',
    panelTitle: 'Background Tasks',
    cancelFailed: 'Failed to Cancel Task',
    succeededTitle: 'Background task finished',
    failedTitle: 'Background task failed',
    partialTitle: 'Background task finished with failures',
    downloadingProgress: 'Downloading {{current}} of {{total}} mods',
    pillCompact: '{{current}}/{{total}}',
    currentMod: 'Now: {{name}}',
    stageWithTime: '{{stage}}, {{elapsed}}',
    progressActive: '{{percent}}%, in progress',
    modsInstalled: '{{done}} of {{total}} mods installed',
    showMods: 'Show mods ({{count}})',
    hideMods: 'Hide mods',
    showFinished: 'Show finished',
    andMore: 'and {{count}} more',
    elapsed: {
      seconds: '{{s}}s',
      minutes: '{{m}}m {{s}}s',
      hours: '{{h}}h {{m}}m',
    },
    stage: {
      queued: 'Queued',
      downloading: 'Downloading',
      linking: 'Linking',
      keys: 'Copying keys',
      done: 'Done',
      failed: 'Failed',
    },
  },
  errorPage: {
    technicalDetails: 'Technical details',
    technicalDetailsText: 'Technical details text',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Could not copy',
    copiedStatus: 'Details copied',
    copyFailedStatus: 'Could not copy the details',
  },
  crash: {
    documentTitle: 'Something went wrong · Aegis',
    label: 'ERROR',
    title: 'Something went wrong',
    descriptionRetry: 'The console hit an unexpected problem. Try again, or reload the console.',
    descriptionReload: 'The console hit an unexpected problem. Reload the console to continue.',
    hint: 'If the problem continues, contact your administrator.',
    reload: 'Reload console',
    retry: 'Try again',
    unknownError: 'An unexpected routing error occurred.',
    route: 'Route: {{path}}',
    time: 'Time: {{time}}',
  },
  notFound: {
    documentTitle: 'Page not found',
    label: 'ERROR 404',
    title: 'Page not found',
    description: 'The page you are looking for does not exist or has been moved.',
    backToDashboard: 'Back to dashboard',
    goBack: 'Go back',
    pathLabel: 'Path',
    hint: 'If you entered the address manually, check it and try again.',
  },
  placeholder: {
    badge: 'Planned Feature',
    pages: {
      system: {
        title: 'System Telemetry',
        description:
          'Host aggregate resources, DayZ server process footprint, and manager service utilization over time.',
      },
      audit: {
        title: 'Audit Event Stream',
        description:
          'Full-text searchable audit log capturing operator interventions, logins, and automated background tasks.',
      },
      logsRpt: {
        title: 'Server RPT Logs',
        description:
          'Live streaming runtime engine logs, diagnostics, and collision geometry output.',
      },
      logsAdm: {
        title: 'Administration Logs',
        description:
          'Live streaming player combat events, damage tracking, and connection/disconnection activity.',
      },
      logsScript: {
        title: 'Script Engine Logs',
        description:
          'Live streaming Enforce script output, mod execution traces, and unhandled exceptions.',
      },
      worldMap: {
        title: 'Tactical GIS World Map',
        description:
          'High-resolution interactive world map with real-time entity tracking and coordinate navigation.',
      },
      worldLoot: {
        title: 'Central Economy Loot Heatmap',
        description:
          'Spatial loot distribution density and tier cluster visualization across the map.',
      },
      economyTypes: {
        title: 'Types Workbench',
        description:
          'High-performance virtualized types.xml editor with pre-commit XML schema validation and diff rollback.',
      },
      economySpawnableTypes: {
        title: 'Spawnable Types Editor',
        description:
          'cfgspawnabletypes.xml weapon attachments, vehicle parts, and cargo preset configuration.',
      },
      settingsApp: {
        title: 'Aegis Appliance Settings',
        description:
          'Daemon web server port, reverse proxy trust, database WAL management, and module toggles.',
      },
      settingsDiscord: {
        title: 'Discord Notifications',
        description:
          'Outbound webhook channels for lifecycle announcements, admin alerts, and 30-second live status presence.',
      },
      settingsOperators: {
        title: 'Console Operators',
        description: 'Administrator account management and session supervision.',
      },
      settingsAutomation: {
        title: 'Automation & Watchdog',
        description:
          'Scheduled cron restart pipelines with warning broadcasts, and tri-vector watchdog health checks.',
      },
      settingsBackups: {
        title: 'Backups & Retention',
        description:
          'Automated server data snapshots, retention policies, and one-click recovery point restoration.',
      },
    },
  },
  forms: {
    noChanges: 'No changes to save',
    discard: {
      title: 'Discard unsaved changes?',
      description: 'You have changes that have not been saved. They will be lost if you continue.',
      keepEditing: 'Keep editing',
      confirm: 'Discard changes',
    },
  },
  markdown: {
    noMatchesTitle: 'No documentation matches your search',
    noMatchesDescription: 'No sections matching "{{query}}" were found. Try another keyword.',
  },
  errors: {
    operationFailed: 'Operation Failed',
    unexpected: 'An unexpected error occurred. Please try again.',
    couldNotLoadData: 'Could Not Load Data',
  },
  serverEvents: {
    restartStartFailed: {
      title: 'The server stopped but did not start again',
      description: '{{message}} Check the launch settings, then start it from the Start tile.',
    },
    restartFailed: {
      title: 'The scheduled restart did not run',
      description: '{{message}} The server is still running; Force-stop is still available.',
    },
    stopFailed: {
      title: 'The scheduled stop did not run',
      description: '{{message}} The server is still running; Force-stop is still available.',
    },
  },
  serverExit: {
    exitCode: 'exit {{code}}',
    label: '{{reason}} ({{detail}})',
    description: '{{label}} at {{at}}',
  },
};
