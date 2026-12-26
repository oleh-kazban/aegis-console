export const modulesEnUS = {
  page: {
    title: 'Modules',
    subtitle:
      "Choose which modules work on this server. Auto turns a module on when the server's mods include what it needs.",
    states: { auto: 'Auto', on: 'On', off: 'Off' },
    detected: 'Detected',
    notDetected: 'Not detected',
    controlLabel: 'Mode for {{name}}',
    loading: 'Loading modules',
    empty: { title: 'No modules', description: 'This build of Aegis has no modules.' },
    loadFailed: {
      title: 'Could not load modules',
      description: 'Check the connection and try again.',
      retry: 'Try again',
    },
    saveFailed: 'Could not change the module',
  },
};
