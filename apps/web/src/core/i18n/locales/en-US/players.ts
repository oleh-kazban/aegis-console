// English strings for the players page (DSM-00195).
export const playersEnUS = {
  title: 'Players',
  subtitle: 'Players connected to <server>{{serverName}}</server>.',
  searchLabel: 'Search players',
  searchPlaceholder: 'Search by name or GUID…',
  count: 'Players connected: {{count}}',
  updated: 'Updated {{time}}',
  tableLabel: 'Connected players',
  columns: { name: 'Name', guid: 'GUID', ip: 'IP address', ping: 'Ping (ms)' },
  lobby: 'Lobby',
  noValue: 'Not available',
  empty: {
    title: 'No players connected',
    description: 'Players appear here after they join the server.',
  },
  noMatch: { title: 'No matching players', description: 'Change or clear the search.' },
  openSettings: 'Open server settings',
  stale: {
    title: 'The player list was not updated',
    description: 'These are the players as of {{time}}. Aegis will try again.',
  },
  loadError: {
    title: 'Could not load the player list',
    description: 'Aegis did not return the list. It will try again, or select Refresh.',
  },
  serversError: 'Could not load servers',
  unavailable: {
    'not-running': {
      title: 'Server is not running',
      starting: 'Server is starting',
      description: 'The player list is available while the server is running.',
    },
    'not-configured': {
      title: 'RCON password is not set',
      description:
        'Stop the server, set a BattlEye RCON password in server settings, then start it.',
    },
    'secret-unavailable': {
      title: 'The stored RCON password cannot be read',
      description: 'Stop the server, enter the password again in server settings, then start it.',
    },
    'login-failed': {
      title: 'BattlEye rejected the RCON password',
      description:
        'Restart the server so that it uses the saved password. If this continues, set the password again in server settings.',
    },
    unreachable: {
      title: 'BattlEye RCON is unreachable',
      description: 'Check the RCON port and bind IP in server settings. Aegis will try again.',
    },
    timeout: {
      title: 'BattlEye RCON did not answer',
      description:
        'Check the RCON port and bind IP in server settings. The server may also still be loading. Aegis will try again.',
    },
    'bad-response': {
      title: 'Unexpected answer from RCON',
      description: 'Aegis could not read the player list, so no players are shown.',
    },
  },
};
