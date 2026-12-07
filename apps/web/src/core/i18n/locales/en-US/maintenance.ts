// English strings for the maintenance area (R13 part B).
export const maintenanceEnUS = {
  page: {
    title: 'Maintenance & Lifecycle',
    subtitle: 'Control the DayZ server process for <name>{{name}}</name>.',
  },
  lifecycle: {
    title: 'Server lifecycle',
    subtitle: 'Start and stop the DayZ server process. These actions affect connected players.',
    noProcess: 'No server process is running.',
    lastRun: 'Last run: {{description}}',
    runtime: 'PID {{pid}} · started {{startedAt}}',
  },
  start: {
    title: 'Start server',
    description:
      'Launch the DayZ server with its compiled launch command. It counts as running once it has stayed up for the startup window.',
    button: 'Start server',
    errorTitle: 'Start Failed',
  },
  forceStop: {
    title: 'Force-stop',
    description:
      'Kill the server process immediately, without saving the world. Use it when a normal stop does not work.',
    button: 'Force-stop',
    confirmTitle: 'Force-stop "{{name}}"?',
    confirmDescription:
      'The process is killed without saving. World progress since the last save is lost, and connected players are disconnected immediately.',
    keepRunning: 'Keep running',
    errorTitle: 'Force-stop Failed',
  },
  stop: {
    title: 'Stop server',
    description:
      'Save the world and shut the server down through RCON, now or after warning players.',
    button: 'Stop server',
    dialogTitle: 'Stop "{{name}}"',
    dialogSubtitle: 'DayZ saves the world and shuts down through RCON.',
    nowSummary: 'The server stops right away and players are disconnected.',
    delayedSummary:
      'Players are warned now and the server stops in {{delay}}. You can cancel until then.',
    submitNow: 'Stop now',
    submitDelayed: 'Schedule stop',
    scheduledFor: 'Stop scheduled for {{time}}',
    countdown: 'Stops in {{countdown}}',
    due: 'Stopping now…',
    cancel: 'Cancel scheduled stop',
    errorTitle: 'Stop Failed',
    failedTitle: 'The scheduled stop did not run',
  },
  restart: {
    title: 'Restart server',
    description:
      'Save the world, shut down through RCON and start again, now or after warning players.',
    button: 'Restart server',
    dialogTitle: 'Restart "{{name}}"',
    dialogSubtitle: 'DayZ saves the world, shuts down through RCON, then starts again.',
    nowSummary: 'The server restarts right away; players are disconnected until it is back.',
    delayedSummary:
      'Players are warned now and the server restarts in {{delay}}. You can cancel until then.',
    submitNow: 'Restart now',
    submitDelayed: 'Schedule restart',
    scheduledFor: 'Restart scheduled for {{time}}',
    countdown: 'Restarts in {{countdown}}',
    due: 'Restarting now…',
    cancel: 'Cancel scheduled restart',
    errorTitle: 'Restart Failed',
    failedTitle: 'The scheduled restart did not run',
    startFailedTitle: 'The server stopped but did not start again',
  },
  failure: {
    stillRunning: '{{message}} The server is still running; Force-stop is still available.',
    startPhase: '{{message}} Check the launch settings, then start it from the Start tile.',
  },
  cancelErrorTitle: 'Cancel Failed',
  dialog: {
    when: 'When',
    warningLabel: 'In-game warning (optional)',
    delayNow: 'Now',
    delayMinutes: '{{minutes}} min',
  },
  delay: {
    minutes_one: '{{count}} minute',
    minutes_other: '{{count}} minutes',
  },
  blockers: {
    alreadyRunning: 'The server is already running.',
    alreadyStarting: 'The server is already starting.',
    stopping: 'The server is stopping. Wait until it has stopped.',
    checking: 'Checking whether the server can start…',
    editLocked:
      'serverDZ.cfg is being edited by {{holderName}}. Start is available once editing ends.',
    commandNotReadyWithIssue: 'The launch command is not ready: {{issue}}',
    commandNotReady: 'The launch command is not ready.',
    notRunning: 'The server is not running.',
    stillStarting: 'The server is still starting. Wait until it is running.',
    restarting: 'The server is restarting. It starts again once it has stopped.',
    alreadyStopping: 'The server is already stopping.',
    notRunningUseStart: 'The server is not running. Use Start instead.',
    restartScheduled: 'A restart is already scheduled. Cancel it to choose another time.',
    stopScheduled: 'A stop is already scheduled. Cancel it to choose another time.',
  },
};
