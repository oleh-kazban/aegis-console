// English strings for the dashboard area (R13 part B).
export const dashboardEnUS = {
  title: 'Dashboard',
  welcome: 'Welcome back, <strong>{{name}}</strong>.',
  addServer: 'Add DayZ Server',
  hero: {
    address: 'Server address',
    gamePort: 'Game port',
    queryPort: 'Query port',
    uptime: 'Uptime',
    copyAddress: 'Copy address',
    copied: 'Copied',
    copyFailed: 'Could not copy the address',
    addAddress: 'Add a public address',
  },
  players: {
    label: 'Players',
    starting: 'Server is starting',
    // Why the live query has no answer, keyed by the API's `reason`.
    unavailable: {
      'not-running': 'Server is not running',
      timeout: 'Server does not answer',
      unreachable: 'Query port is unreachable',
      'bad-response': 'Unexpected answer from the server',
    },
    loading: 'Checking the server',
  },
  telemetry: {
    serverCpu: 'Server CPU',
    serverMemory: 'Server memory',
    hostCpu: 'Host CPU',
    hostMemory: 'Host memory',
    notRunning: 'Server is not running',
    waiting: 'Waiting for the first reading',
    measuring: 'Measuring',
    unavailable: 'Readings are unavailable',
    loading: 'Loading readings',
    units: { gb: 'GB' },
    // Under the host memory share, e.g. "29.6 of 32.0 GB".
    usedOfTotal: '{{used}} of {{total}} GB',
    levels: { high: 'High', critical: 'Critical' },
  },
  // Unit suffixes of the uptime, e.g. "2h 14m".
  uptimeUnits: {
    d: 'd',
    h: 'h',
    m: 'm',
    s: 's',
  },
  steamHealth: {
    title: 'SteamCMD Unavailable',
    description: 'Mod downloads and server updates are disabled until SteamCMD is configured.',
    configure: 'Configure Steam',
    dismiss: 'Dismiss SteamCMD warning',
  },
};
