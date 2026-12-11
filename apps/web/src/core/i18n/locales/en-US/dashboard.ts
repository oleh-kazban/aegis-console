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
  // Unit suffixes of the uptime, e.g. "2h 14m".
  uptimeUnits: {
    d: 'd',
    h: 'h',
    m: 'm',
    s: 's',
  },
};
