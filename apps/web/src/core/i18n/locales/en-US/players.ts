// English strings for the players page (DSM-00195).
export const playersEnUS = {
  title: 'Players',
  subtitle: 'Online, offline, banned and whitelisted players of <server>{{serverName}}</server>.',
  searchLabel: 'Search players',
  searchPlaceholder: 'Search by name, ID, IP, reason or note…',
  count: 'Players connected: {{count}}',
  updated: 'Updated {{time}}',
  tableLabel: 'Players',
  addBan: 'Add ban',
  sendMessage: 'Send message',
  addToWhitelist: 'Add to whitelist',
  columns: {
    nickname: 'Nickname',
    status: 'Status',
    lastSeen: 'Last seen',
    ban: 'Ban',
    whitelist: 'Whitelist',
    steam64: 'Steam64 ID',
    uid: 'Bohemia UID',
    guid: 'BattlEye GUID',
    ip: 'IP address',
    ping: 'Ping (ms)',
    rconId: 'RCON ID',
    actions: 'Actions',
  },
  status: {
    online: 'Online',
    offline: 'Offline',
    neverSeen: 'Never seen',
    now: 'Now',
    never: 'Never',
  },
  filters: {
    label: 'Filter players by status',
    all: 'All',
    online: 'Online',
    offline: 'Offline',
    banned: 'Banned',
    whitelisted: 'Whitelisted',
  },
  ban: {
    permanent: 'Permanent',
    timeLeft: '{{time}} left',
    ip: 'IP {{address}}',
    guid: 'GUID {{id}}',
    none: 'Not banned',
    unknown: 'Unknown',
  },
  lift: {
    description: 'Remove {{target}} from bans.txt so {{name}} can connect again.',
  },
  actions: {
    removeFromWhitelist: 'Remove from whitelist',
    liftBan: 'Lift ban',
    menuLabel: 'Actions for {{name}}',
    addToWhitelist: 'Add to whitelist',
    kick: 'Kick player',
    ban: 'Ban player',
  },
  kickModal: {
    title: 'Kick {{name}}',
    description:
      'Disconnect this player from the server immediately. They may reconnect unless banned.',
    reasonLabel: 'Reason (optional)',
    reasonPlaceholder: 'e.g. AFK in safe zone',
    confirm: 'Kick player',
  },
  banModal: {
    title: 'Ban {{name}}',
    description: 'Disconnect and block this player from reconnecting via BattlEye.',
    offlineDescription:
      'Add {{name}}’s BattlEye GUID to bans.txt so they cannot reconnect. If the server is running, Aegis reloads bans via RCON.',
    durationLabel: 'Duration',
    durations: {
      '60': '1 hour',
      '1440': '1 day',
      '10080': '7 days',
      '0': 'Permanent',
    },
    reasonLabel: 'Reason (optional)',
    reasonPlaceholder: 'e.g. Cheating or griefing',
    confirm: 'Ban player',
  },
  messageModal: {
    title: 'Send message to players',
    description: 'Everyone on the server receives it. One line, up to 120 characters.',
    label: 'Message',
    placeholder: 'e.g. Event at the airfield in 10 minutes',
    confirm: 'Send message',
    notRunning: 'The server is not running.',
    noRcon: 'No usable RCON password. Set it in Server Settings while the server is stopped.',
    loginFailed: 'BattlEye rejected the RCON password. The message was not sent.',
    unreachable:
      'BattlEye RCON did not answer. The message may have arrived, so sending it again can show it twice.',
  },
  bans: {
    loadError: {
      title: 'Could not load bans',
      description: 'Aegis could not read BattlEye bans.txt for this server.',
    },
    addModal: {
      title: 'Add ban',
      description:
        'Write a BattlEye GUID or IPv4 ban to bans.txt. If the server is running, Aegis reloads bans via RCON.',
      targetLabel: 'BattlEye GUID or IPv4 address',
      targetPlaceholder: '32-character hex GUID or 203.0.113.10',
      confirm: 'Add ban',
    },
    liftConfirm: {
      title: 'Lift ban?',
      description: 'Remove {{target}} from bans.txt so this player can connect again.',
      confirm: 'Lift ban',
    },
  },
  whitelist: {
    listed: 'Listed',
    unknown: 'Unknown',
    none: 'Not listed',
    uid: 'UID {{id}}',
    disabledNotice: {
      title: 'Whitelist is not enabled in serverDZ.cfg',
      description:
        'Set enableWhitelist = 1 in serverDZ.cfg so DayZ enforces whitelist.txt on player connections.',
    },
    loadError: {
      title: 'Could not load whitelist',
      description: 'Aegis could not read whitelist.txt for this server.',
    },
    addModal: {
      title: 'Add to whitelist',
      description:
        'Add Steam64 or 44-character Bohemia UID entries to whitelist.txt. Existing comments are preserved.',
      onlineHint: 'Aegis has no Steam64 ID or Bohemia UID for {{name}} yet. Paste one below.',
      modeLabel: 'Entry mode',
      modeSingle: 'Single entry',
      modeBulk: 'Bulk paste',
      idLabel: 'Steam64 or Bohemia UID',
      idPlaceholder: '76561198012345678 or 44-char Bohemia UID',
      commentLabel: 'Note (optional // comment)',
      commentPlaceholder: 'e.g. Squad leader / VIP',
      bulkLabel: 'One entry per line (ID // optional note)',
      bulkPlaceholder: '76561198012345678 // Alice\n76561198087654321 // Bob',
      bulkEmptyError: 'Enter at least one valid Steam64 or Bohemia UID.',
      bulkInvalidError: 'Unrecognized player ID on line: {{sample}}',
      confirm: 'Add to whitelist',
      allSkipped: 'All pasted entries are already on the whitelist.',
    },
    removeConfirm: {
      title: 'Remove from whitelist?',
      description:
        'Remove {{name}} from whitelist.txt? Every Steam64 and Bohemia UID entry for this player is removed.',
      confirm: 'Remove',
    },
  },
  validation: {
    message: 'Enter 1–120 characters, without tabs or other control or text-direction characters.',
    banTarget: 'Enter a 32-character BattlEye GUID or an IPv4 address.',
    reason: 'Use one line of Latin letters, digits and punctuation.',
    playerId: 'Enter a 17-digit Steam64 ID or a 44-character Bohemia UID.',
    comment: 'The note must be one line of 120 characters or fewer.',
    bulkTooMany: 'Paste no more than 200 lines.',
  },
  errors: {
    message: 'Could not send the message',
    kick: 'Could not kick the player',
    ban: 'Could not add the ban',
    lift: 'Could not lift the ban',
    whitelistAdd: 'Could not add to the whitelist',
    whitelistRemove: 'Could not remove from the whitelist',
  },
  lobby: 'Lobby',
  noValue: 'Not available',
  empty: {
    all: {
      title: 'No players yet',
      description:
        'Players appear here after they join the server. You can also add a ban or a whitelist entry.',
    },
    online: {
      title: 'No players online',
      description: 'Players appear here while they are connected.',
    },
    offline: {
      title: 'No offline players',
      description: 'Players who were seen and have left appear here.',
    },
    banned: {
      title: 'No banned players',
      description: 'Use "Add ban" to ban a BattlEye GUID or IPv4 address.',
    },
    whitelisted: {
      title: 'No whitelisted players',
      description: 'Use "Add to whitelist" to add a Steam64 ID or Bohemia UID.',
    },
    bansUnknown: {
      title: 'Bans are unknown',
      description: 'Aegis could not read bans.txt.',
    },
    whitelistUnknown: {
      title: 'Whitelist is unknown',
      description: 'Aegis could not read whitelist.txt.',
    },
    liveUnknown: {
      title: 'Live status is unknown',
      description: 'Aegis cannot tell who is online right now.',
    },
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
    storedOnly: 'Live status is unknown. Stored players, bans and whitelist entries are shown.',
    'not-running': {
      title: 'Server is not running',
      starting: 'Server is starting',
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
      description: 'Aegis could not read the player list.',
    },
  },
};
