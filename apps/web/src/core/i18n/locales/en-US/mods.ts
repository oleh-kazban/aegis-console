// English strings for the mods area (R13 part B).
export const modsEnUS = {
  page: {
    title: 'Mods Management',
    subtitle:
      'Curate Steam Workshop and local mods, sequence load order, and preview launch flags for <server>{{serverName}}</server>.',
    loadErrorTitle: 'Unable to Load Server Mods',
    loadErrorDescription:
      'Could not retrieve the mod inventory for the selected server. Please try again.',
  },
  header: {
    checkUpdates: 'Check for updates',
    importPreset: 'Import Preset',
    exportPreset: 'Export Preset',
    exportUnavailable: 'No Workshop mods configured to export',
    addMod: 'Add Mod',
  },
  remove: {
    title: 'Remove Mod from Server',
    description:
      'Remove "{{name}}" from {{serverName}}? Load order will be re-indexed automatically.',
    confirm: 'Remove Mod',
  },
  banners: {
    lockedTitle: 'Server is Active — Mod Configuration Locked',
    lockedBody:
      'This server is currently <status>{{status}}</status>. Adding, editing, toggling, reordering, and deleting mods are disabled while the process is active. You may still check for Steam Workshop updates.',
    updatesTitle: 'Workshop Updates Available',
    updatesBody_one:
      '{{count}} update available on Steam Workshop compared to your recorded sync timestamps.',
    updatesBody_other:
      '{{count}} updates available on Steam Workshop compared to your recorded sync timestamps.',
    reorderPausedFilteredAndSorted:
      'Load order drag-and-drop and move controls are disabled while search, status filters, or custom sorting are active.',
    reorderPausedFiltered:
      'Load order drag-and-drop and move controls are disabled while search or status filters are active.',
    reorderPausedSorted:
      'Load order drag-and-drop and move controls are disabled while custom sorting is active.',
    resetSort: 'Reset to Load Order',
  },
  toolbar: {
    filterLabel: 'Filter mods',
    searchPlaceholder: 'Search by mod name, @folder, or Workshop ID...',
    statusFilterLabel: 'Filter by sync status',
    targetFilterLabel: 'Filter by load target',
    allStatuses: 'All sync statuses',
    allTargets: 'All targets',
  },
  columns: {
    order: 'Order',
    mod: 'Mod',
    folderName: '@Folder',
    loadTarget: 'Target',
    sizeBytes: 'Size',
    syncStatus: 'Sync Status',
    remoteUpdatedAt: 'Workshop Updated',
    lastSyncedAt: 'Last Synced',
    createdAt: 'Added',
    enabled: 'Enabled',
    actions: 'Actions',
  },
  syncStatus: {
    upToDate: 'Up to date',
    updateAvailable: 'Update available',
    notSynced: 'Not synced',
    local: 'Local',
  },
  targets: {
    clientServer: 'Client & Server',
    serverOnly: 'Server Only',
    serverOnlyTag: 'Server-Only',
    clientOptional: 'Client Optional',
    clientServerFlag: 'Client & Server (-mod=)',
    serverOnlyFlag: 'Server Only (-serverMod=)',
    clientOptionalLegacy: 'Client Optional (Legacy)',
  },
  table: {
    label: 'Server mods inventory',
    emptyFilteredTitle: 'No matching mods',
    emptyFilteredDescription: 'Try clearing your search query or status filters.',
    emptyTitle: 'No mods configured',
    emptyDescription:
      'Add Steam Workshop items, collections, or local mods to build your server load order.',
    reorder: 'Reorder {{name}}',
    enable: 'Enable {{name}}',
    actions: 'Actions for {{name}}',
    workshopLink: 'Workshop #{{id}}',
    localMod: 'Local directory mod',
    missingFolder: 'Missing @folder',
    markSynced: 'Mark as synced',
    moveUp: 'Move up',
    moveDown: 'Move down',
  },
  size: {
    unknown: 'Unknown size',
    megabytes: '{{value}} MB',
    gigabytes: '{{value}} GB',
  },
  itemMeta: 'ID: {{id}} • {{target}}',
  launch: {
    title: 'Launch Parameter Preview',
    subtitle: 'Read-only DayZ CLI flags compiled from enabled mods in ascending load order',
    copied: 'Copied',
    copyAll: 'Copy Combined Flags',
    copiedAll: 'Copied All Flags',
    missingTitle: 'Mods Missing @Folder Name',
    missing_one:
      '{{count}} enabled mod does not have a configured <code>@folderName</code>. On start, Aegis looks for its folder on disk by Workshop ID or mod name. If none is found, the server does not start. Edit the mod to assign its <code>@folderName</code>.',
    missing_other:
      '{{count}} enabled mods do not have a configured <code>@folderName</code>. On start, Aegis looks for their folders on disk by Workshop ID or mod name. If any is not found, the server does not start. Edit each mod to assign its <code>@folderName</code>.',
    clientServer: 'Client & Server Mods (-mod=)',
    serverOnly: 'Server-Only Mods (-serverMod=)',
    clientServerEmpty: 'No enabled client/server mods with a @folderName',
    serverOnlyEmpty: 'No enabled server-only mods with a @folderName',
  },
  fields: {
    name: 'Mod Name',
    folder: '@Folder Name',
    loadTarget: 'Load Target',
  },
  validation: {
    nameRequired: 'Mod name is required.',
    folderRequired: 'Mod folder name is required.',
    folderFormat: 'Mod folder name must start with @ and include at least one character.',
    folderForbidden: 'Mod folder name contains forbidden characters.',
  },
  edit: {
    title: 'Edit Mod Configuration',
    description: 'Update display name, <code>@folderName</code>, and launch target',
    folderHint: 'Must begin with @ and match the mod directory name on disk.',
    save: 'Save Changes',
    failed: 'Failed to Update Mod',
  },
  addMod: {
    description:
      'Resolve a Steam Workshop item or collection, search Workshop, or register a local mod',
    tabsLabel: 'Add mod source',
    tabs: {
      url: 'URL / ID / Collection',
      search: 'Search Workshop',
      local: 'Local Mod',
    },
    titles: {
      clientServer: 'Add Client & Server Mod',
      serverOnly: 'Add Server-Only Mod',
      clientOptional: 'Add Client-Optional Mod',
    },
    selectItem: 'Select {{name}}',
    itemId: 'ID: {{id}}',
    alreadyAdded: 'Already added',
    markInstalled: 'Mark as already installed',
    local: {
      namePlaceholder: 'e.g. Server Custom Scripts',
      folderPlaceholder: 'e.g. @ServerCustomScripts',
      folderHint: 'Must start with @ and match the directory inside your server install folder.',
      submit: 'Add Local Mod',
      failed: 'Failed to Add Local Mod',
    },
    url: {
      label: 'Steam Workshop URL or PublishedFileId',
      placeholder:
        'e.g. 1559212036 or https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036',
      lookup: 'Lookup',
      collection: 'Collection: <title>{{title}}</title>',
      collectionFallback: 'Steam Workshop Collection',
      resolved_one: '{{count}} DayZ mod resolved',
      resolved_other: '{{count}} DayZ mods resolved',
      skippedTitle: 'Non-DayZ Items Filtered',
      skipped_one:
        '{{count}} item was skipped because it does not target DayZ (AppID 221100) or is unavailable.',
      skipped_other:
        '{{count}} items were skipped because they do not target DayZ (AppID 221100) or are unavailable.',
      markInstalledHint: 'Initialize sync status as Up to date instead of Not synced',
      addSelected: 'Add Selected Mod',
      addCount_one: 'Add {{count}} Mod',
      addCount_other: 'Add {{count}} Mods',
      inputRequired: 'Enter a Steam Workshop URL or PublishedFileId.',
      inputInvalid: 'Enter a numeric Workshop ID or a steamcommunity.com Workshop URL.',
      lookupFailed: 'Workshop Lookup Failed',
      addFailed: 'Failed to Add Mod',
      collectionFailed: 'Failed to Import Collection',
    },
    search: {
      label: 'Search DayZ Steam Workshop',
      placeholder: 'e.g. CF, Community Online Tools, Trader...',
      submit: 'Search',
      apiKeyTitle: 'Steam Web API Key Required',
      apiKeyLink: 'Configure Steam Web API Key in Steam Settings',
      apiKeyBody:
        'Workshop keyword search requires a Steam Web API Key encrypted in the Aegis appliance vault. You can still add mods anytime via the URL / ID / Collection tab without a key.',
      noResults: 'No matching DayZ Workshop items found.',
      markInstalledHint: 'Initialize sync status as Up to date',
      addSelected: 'Add Selected',
      addCount_one: 'Add {{count}} Mod',
      addCount_other: 'Add {{count}} Mods',
      searchFailed: 'Workshop Search Failed',
      addFailed: 'Failed to Add Selected Mods',
    },
  },
  import: {
    title: 'Import Mod Preset',
    description: 'Import a DayZ launcher JSON preset containing client and server workshop mods.',
    submit: 'Import Preset',
    lockedHint: 'Cannot import mods while server is active',
    lockedBody:
      'Mod configuration cannot be modified while the server process is active. Stop the server to import presets.',
    tabsLabel: 'Preset intake method',
    tabs: {
      file: 'Upload File',
      json: 'Paste JSON',
    },
    fileLabel: 'Preset File (.json)',
    fileHint: 'Select or drop a DayZ launcher preset JSON file up to 2 MB.',
    jsonLabel: 'Preset JSON Content',
    replaceTitle: 'Replace Workshop Mods',
    replaceDescription_one:
      '{{count}} Workshop mod not in the preset will be removed from this server. Mods already installed keep their settings.',
    replaceDescription_other:
      '{{count}} Workshop mods not in the preset will be removed from this server. Mods already installed keep their settings.',
    replaceConfirm: 'Replace Mods',
    failed: 'Failed to Import Mod Preset',
    fileReadError: 'Could not read the selected file. Try selecting it again.',
    emptyPreset: 'Preset contains no mods (both steamWsMods and steamWsServerMods are empty).',
    invalidJson: 'Invalid JSON syntax',
    invalidJsonDetail: 'Invalid JSON syntax: {{message}}',
    strategy: {
      title: 'Import Strategy',
      merge: 'Merge with existing',
      mergeHint: 'Appends new mods, skips duplicates. Preserves existing order.',
      replace: 'Replace all workshop mods',
      replaceHint:
        'Workshop mods follow the preset order; mods not in it are removed. Installed mods keep their settings and local mods keep their position.',
    },
    diff: {
      title: 'Diff Preview',
      clientServerTotal: '{{total}} Client & Server',
      serverOnlyTotal: '{{total}} Server-Only',
      toAdd: 'To Add',
      installed: 'Installed',
      toRemove: 'To Remove',
      skipped: 'Skipped',
      duplicates_one:
        '{{count}} duplicate preset entry will be ignored; the first occurrence of each Workshop ID is used.',
      duplicates_other:
        '{{count}} duplicate preset entries will be ignored; the first occurrence of each Workshop ID is used.',
      statusNew: 'New',
      statusInstalled: 'Already Installed',
      statusRemoved: 'Will be removed',
    },
  },
  export: {
    title: 'Export Mod Preset',
    description: 'Generate and download a DayZ launcher JSON preset containing workshop mods.',
    download: 'Download Preset',
    includeDisabled: 'Include disabled mods',
    includeDisabledHint:
      'When unchecked, only currently enabled workshop mods will be included in the exported preset. Local mods are strictly omitted. Presets do not store the enabled state, so disabled mods are imported as enabled.',
    total: 'Total to Export',
    emptyTitle: 'No Exportable Mods',
    emptyBody:
      'No enabled workshop mods are available to export. Enable mods or check "Include disabled mods" to export.',
    listTitle: 'Mods to be Exported ({{total}})',
    itemMetaDisabled: 'ID: {{id}} • {{target}} • (Disabled)',
    disabled: 'Disabled',
    failed: 'Failed to Export Mod Preset',
  },
  errors: {
    toggleFailed: 'Failed to Toggle Mod',
    markSyncedFailed: 'Failed to Mark Mod as Synced',
    removeFailed: 'Failed to Remove Mod',
    reorderFailed: 'Failed to Save Load Order',
    updateCheckFailed: 'Update Check Failed',
  },
};
