import type { ConfigDiagnosticCode } from '@aegis/api-contracts';

// English strings for the serverSettings area (R13 part B).

/**
 * Config diagnostics by code (D9). Only codes with one fixed message are listed; the others
 * carry setting names or values, so the list shows the server's message for them.
 */
const diagnosticMessages: Partial<Record<ConfigDiagnosticCode, string>> = {
  UNTERMINATED_STRING: 'String is not closed with a double quote',
  UNTERMINATED_COMMENT: 'Block comment is not closed with */',
  UNEXPECTED_CLOSING_BRACE: "Unexpected '}' without a matching class",
  MISSING_CLASS_NAME: "Expected a base class name after ':'",
  NESTED_ARRAY_UNSUPPORTED: 'Nested arrays are not supported',
  UNCLOSED_ARRAY: "Array is not closed with '}'",
};

export const serverSettingsEnUS = {
  errors: {
    noActiveServer: 'No active server selected',
  },
  page: {
    title: 'Server Settings',
    subtitle:
      'Manage ports, execution flags, BattlEye RCON, file paths, and serverDZ.cfg for <name>{{name}}</name>.',
    addServer: 'Add new server',
    notFoundTitle: 'Server Not Found',
    notFoundBody:
      'Unable to load configuration for the selected server. It may have been deleted or the ID is invalid.',
    lockedTitle: 'Server is Active — Configuration Locked',
    lockedBody:
      'This server is currently <status>{{status}}</status>. Server identity, network settings, credentials, file paths, and launch parameters are locked to prevent runtime state corruption. Only description and default instance assignment may be changed while active.',
    updateErrorTitle: 'Update Failed',
    deleteErrorTitle: 'Delete Failed',
    deletedServerFallback: 'Server',
  },
  delete: {
    zoneTitle: 'Danger Zone',
    title: 'Delete Server Instance',
    description:
      'Permanently removes this server from the Aegis console. Game files and missions on disk remain intact.',
    lockedHint: 'Server must be stopped before deletion.',
    button: 'Delete server',
    confirmDescription:
      'Are you sure you want to delete "{{name}}"? This action removes the server from Aegis. Game files and missions on disk remain intact. Any backups stay in the Aegis data folder: they hold the server, admin and RCON passwords in clear text, and Aegis can no longer list or delete them.',
  },
  validation: {
    nameRequired: 'Server name is required.',
    installPathRequired: 'Installation path is required.',
    gameRconPortsDistinct: 'Game port and RCON port must be distinct.',
    queryPortDistinct: 'Query port must differ from the game port and the RCON port.',
    portsDistinct: 'Game port, query port, and RCON port must all be distinct.',
    cpuCountRange:
      'CPU count must be a whole number between {{min}} and {{max}}, or empty for the engine default.',
    fpsLimitRange:
      'FPS limit must be a whole number between {{min}} and {{max}}, or empty for the engine default.',
    portRange: 'Port must be between {{min}} and {{max}}.',
    serverName: {
      tooLong: 'Server name must not exceed {{max}} characters.',
      controlCharacters: 'Control characters (CR, LF, null bytes) are forbidden',
    },
    rconPassword: {
      length: 'RCON password must be between {{min}} and {{max}} characters',
      characters:
        'RCON password must use printable ASCII characters without whitespace, quotes, or backslashes',
    },
    rconIp: 'RCON IP must be a valid IPv4 address (e.g. 127.0.0.1)',
    publicAddress: 'Public address must be an IPv4 address or a host name, without a port',
  },
  general: {
    title: 'General Information',
    subtitle: 'Instance name, description, and primary workspace assignment',
    nameLabel: 'Server Name',
    descriptionLabel: 'Description',
    descriptionPlaceholder: 'Instance notes or purpose',
    playerLanguageLabel: 'Server locale',
    playerLanguageHint: 'Language of the in-game warnings before a stop or restart.',
    defaultLabel: 'Default Server Instance',
    defaultDescription:
      'Selected automatically when visiting the console without an explicit server parameter',
  },
  network: {
    title: 'Network & BattlEye RCON',
    subtitle: 'UDP listening port for DayZ game engine and BattlEye RCON configuration',
    gamePort: 'Game Port (UDP)',
    rconPort: 'BattlEye RCON Port',
    rconIp: 'BattlEye RCON Bind IP',
    rconPassword: 'BattlEye RCON Password',
    passwordPlaceholder: 'Min 6 characters',
    publicAddress: 'Public address (optional)',
    publicAddressHint:
      'The IP or host name players connect to. It is shown on the dashboard and changes nothing on the server.',
    lockedHint:
      'Network ports, RCON bind IP, and RCON password cannot be altered while the server process is active.',
  },
  storage: {
    title: 'Storage & File System Paths',
    subtitle: 'Host machine installation directory and derived server data paths',
    validate: 'Validate Paths',
    validateHint:
      'The check briefly writes and removes a small temporary file in the profile and BattlEye folders.',
    validateErrorTitle: 'Path Validation Failed',
    installPath: 'Installation Path',
    installPathPlaceholder: 'e.g. C:\\DayZServer',
    profileDirectory: 'Profile Directory',
    battleyeDirectory: 'BattlEye Directory',
    mission: 'Active Mission',
    missionPlaceholder: 'Select a mission...',
    missionEmpty: 'No missions discovered under mpmissions/',
    executable: 'Executable: {{path}}',
    filePresent: '{{file}} present',
    fileMissing: '{{file}} missing',
    status: {
      valid: 'Valid',
      warning: 'Warning',
      error: 'Error',
      skipped: 'Skipped',
    },
    issuesTitle: 'Issues Detected',
    issuesBody_one:
      'One or more configured DayZ paths failed host validation ({{count}} diagnostic item). Review the highlighted diagnostics below.',
    issuesBody_other:
      'One or more configured DayZ paths failed host validation ({{count}} diagnostic items). Review the highlighted diagnostics below.',
    warningsTitle: 'Verified with Warnings',
    warningsBody_one:
      'Required DayZ paths passed validation on <platform>{{platform}}</platform>, with {{count}} non-blocking warning to review.',
    warningsBody_other:
      'Required DayZ paths passed validation on <platform>{{platform}}</platform>, with {{count}} non-blocking warnings to review.',
    verifiedTitle: 'Verified',
    verifiedBody:
      'Installation, executable, profile, and mission paths are verified on <platform>{{platform}}</platform>.',
  },
  create: {
    title: 'Create DayZ Server',
    description: 'Register a new managed DayZ Dedicated Server instance',
    namePlaceholder: 'e.g. DayZ Namalsk Hardcore',
    descriptionPlaceholder: 'Optional summary or notes',
    gamePort: 'Game Port',
    rconPort: 'RCON Port',
    queryPort: 'Steam query port (optional)',
    queryPortHint:
      'Saved to serverDZ.cfg. Leave empty to use the value from serverDZ.cfg, or a free port.',
    rconPassword: 'RCON Password',
    storageHeading: 'Storage & Paths',
    launchHint:
      'New servers start with the default engine launch options (<code>-cpuCount=4 -doLogs -adminLog -netLog</code>). Adjust them in Server Settings after creation.',
    defaultLabel: 'Default Instance',
    defaultDescription: 'Make this server the primary default instance for the workspace',
    submit: 'Create Server',
    errorTitle: 'Failed to create server',
  },
  launch: {
    title: 'Engine Launch Parameters',
    subtitle: 'Options passed to the DayZ server executable on startup',
    cpuCount: 'CPU Count',
    fpsLimit: 'FPS Limit',
    engineDefault: 'Engine default',
    hint: '<cpu>-cpuCount</cpu> limits the CPU cores the server uses (1–64); <fps>-limitFPS</fps> caps the server simulation rate (1–200). Leave empty for the engine default.',
    loading: 'Loading compiled command',
    unavailableTitle: 'Compiled command unavailable',
    unavailableBody:
      'The launch command preview could not be loaded. Saving launch options still works.',
    options: {
      doLogs: {
        label: 'Server logs',
        description: 'Write the server .RPT and script logs to the profile directory.',
      },
      adminLog: {
        label: 'Admin log',
        description: 'Record player connections, chat, kills, and hits in the .ADM log.',
      },
      netLog: {
        label: 'Network log',
        description: 'Log network traffic statistics for troubleshooting desync.',
      },
      freezeCheck: {
        label: 'Freeze check',
        description: 'Stop the server and write a dump when it hangs for more than five minutes.',
      },
      scriptDebug: {
        label: 'Script debug',
        description: 'Extra script diagnostics. Costs performance; not for production.',
      },
      filePatching: {
        label: 'File patching',
        description:
          'Load unpacked, unsigned data. Development only — a security risk on live servers.',
      },
    },
  },
  command: {
    region: 'Compiled launch command',
    heading: 'Compiled command',
    unsaved: 'Unsaved',
    copied: 'Copied',
    arguments: 'Arguments',
    workingDirectory: 'Working directory: <cwd>{{cwd}}</cwd>',
    notLaunchable: 'The server cannot be launched with these settings',
    review: 'Review before launching',
    openMods: 'Open the Mods page',
    details: 'Show details',
    sources: {
      managed: 'Aegis',
      mods: 'Mods',
      operator: 'Options',
    },
  },
  config: {
    subtitle: 'Raw DayZ server configuration',
    subtitleSourceOfTruth:
      'Raw DayZ server configuration. The file on disk is the source of truth.',
    loadErrorTitle: 'Unable to load serverDZ.cfg',
    loadErrorFallback: 'The configuration file could not be read.',
    createFromTemplate: 'Create from template',
    history: 'History',
    validate: 'Validate',
    done: 'Done',
    conflictTitle: 'serverDZ.cfg changed on disk',
    conflictBody:
      'The file was modified after you started editing. Reload discards your changes; Overwrite replaces the file with your text.',
    reload: 'Reload',
    overwrite: 'Overwrite',
    lastChange: 'Last change: {{source}}',
    lastChangeBy: 'Last change: {{source}} by {{author}}',
    editorLabel: 'serverDZ.cfg contents',
    takeoverTitle: 'Take over editing?',
    takeoverDescription: '{{name}} loses the edit lock and any unsaved changes in their editor.',
    takeOver: 'Take over',
    discardTitle: 'Discard unsaved changes?',
    discardDescription: 'Your edits to serverDZ.cfg will be lost and the edit lock released.',
    discard: 'Discard',
    restoreTitle: 'Restore this revision?',
    restoreDescription:
      'serverDZ.cfg is replaced with the revision from {{time}}. Unsaved changes in the editor are discarded.',
    restore: 'Restore',
    overwriteTitle: 'Overwrite changes on disk?',
    overwriteDescription:
      'The changes made outside this editor are replaced with your text. A backup of the current file is kept.',
    errors: {
      syncFailed: 'Could not sync serverDZ.cfg',
      validationFailed: 'Validation Failed',
      startEditingFailed: 'Unable to Start Editing',
      saveFailed: 'Save Failed',
      reloadFailed: 'serverDZ.cfg could not be reloaded from disk.',
      restoreFailed: 'Restore Failed',
    },
    lock: {
      runningTitle: 'Stop the server to edit',
      runningBody: 'serverDZ.cfg is read-only while the server is running.',
      lockedByOtherTitle: 'Being edited by {{name}} since {{time}}',
      lockedByOtherBody:
        'The file is read-only for you until the other session finishes or you take over.',
      lostTitle: 'Edit lock lost',
      dismiss: 'Dismiss',
      lostTookOver:
        '{{name}} took over editing. Unsaved changes were not written; they stay visible read-only until you dismiss this.',
      lostExpired:
        'Your edit session expired. Unsaved changes were not written; they stay visible read-only until you dismiss this.',
      missingTitle: 'serverDZ.cfg does not exist',
      missingRunning: 'Stop the server to create the file from the Aegis template.',
      missingStopped: 'Create it from the Aegis template, then review and save your settings.',
    },
    diagnostics: {
      serverSource: 'Server validation',
      liveSource: 'Live checks',
      serverNoProblems: 'Server validation: no problems found.',
      liveNoProblems: 'Live checks: no problems found.',
      region: 'Configuration problems',
      errors_one: '{{count}} error',
      errors_other: '{{count}} errors',
      warnings_one: '{{count}} warning',
      warnings_other: '{{count}} warnings',
      position: 'Ln {{line}}, Col {{column}}',
      errorPrefix: 'Error: ',
      warningPrefix: 'Warning: ',
      messages: diagnosticMessages,
    },
    revisions: {
      unavailable: 'Revision history unavailable',
      empty: 'No revisions recorded yet.',
      region: 'Revision history',
      unknownAuthor: 'Unknown author',
      compared: 'Revision from {{time}} compared with the current text',
      sideBySide: 'Side by side',
      unified: 'Unified',
      editToRestore: 'Click Edit to restore a revision.',
      revisionUnavailable: 'Revision unavailable',
      diffLabel: 'Differences between the selected revision and the current text',
      sources: {
        editor: 'Saved in editor',
        restore: 'Restored revision',
        template: 'Created from template',
        external: 'Modified outside Aegis',
      },
    },
  },
};
