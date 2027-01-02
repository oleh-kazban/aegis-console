import type {
  ApiErrorCode,
  ConfigPathInvalidReason,
  ServerAutoStartReason,
  ServerExitReason,
  ServerFsIssueCode,
  ServerStatus,
} from '@aegis/api-contracts';

import { auditEnUS } from './audit';
import { authEnUS } from './auth';
import { backupsEnUS } from './backups';
import { commonEnUS } from './common';
import { dashboardEnUS } from './dashboard';
import { faqEnUS } from './faq';
import { flavorEnUS } from './flavor';
import { logsEnUS } from './logs';
import { maintenanceEnUS } from './maintenance';
import { modsEnUS } from './mods';
import { modulesEnUS } from './modules';
import { operatorsEnUS } from './operators';
import { playersEnUS } from './players';
import { profileEnUS } from './profile';
import { serverSettingsEnUS } from './serverSettings';
import { shellEnUS } from './shell';
import { steamEnUS } from './steam';
import { themeEnUS } from './theme';
import { enUSUiTranslations, type UiTranslations } from './ui';

/** App strings, one file per area (R13 part B). Each area's shape types its keys. */
const appEnUS = {
  common: commonEnUS,
  shell: shellEnUS,
  audit: auditEnUS,
  auth: authEnUS,
  backups: backupsEnUS,
  dashboard: dashboardEnUS,
  faq: faqEnUS,
  flavor: flavorEnUS,
  logs: logsEnUS,
  theme: themeEnUS,
  mods: modsEnUS,
  modules: modulesEnUS,
  operators: operatorsEnUS,
  players: playersEnUS,
  steam: steamEnUS,
  serverSettings: serverSettingsEnUS,
  maintenance: maintenanceEnUS,
  profile: profileEnUS,
};
type AppTranslations = typeof appEnUS;

export type ClientErrorCode = 'CONNECTION_LOST' | 'REQUEST_TIMED_OUT' | 'UNEXPECTED_RESPONSE';

export type NotificationCode =
  | 'CONNECTION_RESTORED'
  | 'SERVER_CREATED'
  | 'SERVER_INSTALL_PATH_MISSING'
  | 'SERVER_EXECUTABLE_MISSING'
  | 'SERVER_UPDATED'
  | 'SERVER_DELETED'
  | 'SERVER_START_REQUESTED'
  | 'SERVER_FORCE_STOPPED'
  | 'SERVER_STOP_REQUESTED'
  | 'SERVER_STOP_SCHEDULED'
  | 'SERVER_STOP_CANCELLED'
  | 'SERVER_RESTART_REQUESTED'
  | 'SERVER_RESTART_SCHEDULED'
  | 'SERVER_RESTART_CANCELLED'
  | 'RESTART_SCHEDULE_ADDED'
  | 'RESTART_SCHEDULE_ENABLED'
  | 'RESTART_SCHEDULE_DISABLED'
  | 'RESTART_SCHEDULE_BACKUP_ENABLED'
  | 'RESTART_SCHEDULE_BACKUP_DISABLED'
  | 'RESTART_SCHEDULE_DELETED'
  | 'PLAYER_MESSAGE_SENT'
  | 'PLAYER_KICKED'
  | 'PLAYER_BANNED'
  | 'BAN_SAVED_RELOADED'
  | 'BAN_SAVED'
  | 'BAN_SAVED_NOT_RELOADED'
  | 'BAN_LIFTED_RELOADED'
  | 'BAN_LIFTED'
  | 'BAN_LIFTED_NOT_RELOADED'
  | 'WHITELIST_ADDED'
  | 'WHITELIST_BULK_ADDED'
  | 'WHITELIST_REMOVED'
  | 'STEAM_SETTINGS_UPDATED'
  | 'STEAM_SESSION_CLEARED'
  | 'STEAM_AUTH_SUCCESS'
  | 'STEAM_CHALLENGE_SUBMITTED'
  | 'STEAM_CHALLENGE_ABORTED'
  | 'STEAM_DIAGNOSTICS_COMPLETED'
  | 'MOD_ADDED'
  | 'MODS_BATCH_ADDED'
  | 'MODS_PRESET_REPLACED'
  | 'MOD_UPDATED'
  | 'MOD_DELETED'
  | 'MODS_REORDERED'
  | 'MOD_UPDATES_CHECKED'
  | 'MOD_MARKED_SYNCED'
  | 'MOD_ENABLED'
  | 'MOD_DISABLED'
  | 'MOD_PRESET_EXPORTED'
  | 'SERVER_CONFIG_SAVED'
  | 'SERVER_CONFIG_CREATED'
  | 'SERVER_CONFIG_RESTORED'
  | 'PROFILE_UPDATED'
  | 'ROOT_ACCOUNT_CREATED'
  | 'PASSWORD_ROTATED'
  | 'SESSION_REVOKED'
  | 'OTHER_SESSIONS_REVOKED'
  | 'CURRENT_SESSION_REVOKED'
  | 'LOG_ALERTS_CLEARED'
  | 'BACKUP_STARTED'
  | 'BACKUP_CANCELLED'
  | 'RESTORE_STARTED'
  | 'WIPE_STARTED'
  | 'RESTORE_CANCELLED'
  | 'WIPE_CANCELLED'
  | 'BACKUPS_DELETED'
  | 'BACKUP_RETENTION_SAVED'
  | 'MODULE_STATE_SAVED'
  | 'OPERATOR_CREATED'
  | 'OPERATOR_DISABLED'
  | 'OPERATOR_ENABLED'
  | 'OPERATOR_PASSWORD_RESET'
  | 'OPERATOR_SESSIONS_REVOKED'
  | 'OPERATOR_DELETED';

export type ToastTranslationEntry = {
  title: string;
  description: string;
};

/** A toast whose description depends on a count (`_one`/`_other`, R-STR-2). */
export type PluralToastTranslationEntry = {
  title: string;
  description_one: string;
  description_other: string;
};

type PluralErrorCode = 'CONFIG_VALIDATION_FAILED';
type PluralNotificationCode =
  | 'MODS_BATCH_ADDED'
  | 'MOD_UPDATES_CHECKED'
  | 'MOD_PRESET_EXPORTED'
  | 'OTHER_SESSIONS_REVOKED'
  | 'BACKUPS_DELETED';

export interface TranslationCatalog extends AppTranslations {
  errors: Record<Exclude<ApiErrorCode, PluralErrorCode>, ToastTranslationEntry> &
    Record<PluralErrorCode, ToastTranslationEntry & PluralToastTranslationEntry>;
  validation: Record<string, string>;
  clientErrors: Record<ClientErrorCode, ToastTranslationEntry>;
  notifications: Record<
    Exclude<NotificationCode, PluralNotificationCode | 'MODS_PRESET_REPLACED'>,
    ToastTranslationEntry
  > &
    Record<PluralNotificationCode, PluralToastTranslationEntry> & {
      MODS_PRESET_REPLACED: ToastTranslationEntry & {
        added_one: string;
        added_other: string;
        kept_one: string;
        kept_other: string;
        removed_one: string;
        removed_other: string;
      };
    };
  serverStatus: Record<ServerStatus, string>;
  serverExitReason: Record<ServerExitReason, string>;
  serverAutoStart: {
    gaveUp: string;
    notStarted: string;
    description: string;
    reason: Record<ServerAutoStartReason, string>;
    body: Record<ServerAutoStartReason, string>;
  };
  serverFsIssues: Record<ServerFsIssueCode, string>;
  configPathReasons: Record<ConfigPathInvalidReason, string>;
  ui: UiTranslations;
}

export const enUSTranslations: TranslationCatalog = {
  ...appEnUS,
  ui: enUSUiTranslations,
  errors: {
    AUTH_INVALID_CREDENTIALS: {
      title: 'Authentication Failed',
      description: 'Invalid username or password. Please check your credentials and try again.',
    },
    AUTH_TOKEN_MISSING_OR_INVALID: {
      title: 'Session Expired',
      description: 'Your session is missing or invalid. Please sign in again.',
    },
    AUTH_SSE_TICKET_INVALID: {
      title: 'Live Updates Unavailable',
      description: 'The live updates connection was refused. It reconnects automatically.',
    },
    AUTH_TOKEN_TYPE_INVALID: {
      title: 'Invalid Authorization Token',
      description: 'The provided token type is not valid for this operation.',
    },
    AUTH_REFRESH_TOKEN_INVALID: {
      title: 'Session Expired',
      description: 'Your session has expired. Please sign in again.',
    },
    AUTH_USER_NOT_FOUND: {
      title: 'Account Not Found',
      description: 'The authenticated user account could not be found.',
    },
    AUTH_FORBIDDEN_ADMIN_REQUIRED: {
      title: 'Access Denied',
      description: 'Administrator privileges are required to perform this action.',
    },
    AUTH_FORBIDDEN_ROOT_REQUIRED: {
      title: 'Access Denied',
      description: 'Only the root account can perform this action.',
    },
    AUTH_SETUP_ALREADY_COMPLETE: {
      title: 'Setup is already complete',
      description: 'Sign in with your account to continue.',
    },
    AUTH_SETUP_SESSION_EXPIRED: {
      title: 'Setup session expired',
      description: 'Restart Aegis to create new setup credentials.',
    },
    AUTH_USERNAME_TAKEN: {
      title: 'Username already taken',
      description: 'Choose a different username.',
    },
    AUTH_TOO_MANY_ATTEMPTS: {
      title: 'Too many sign-in attempts',
      description: 'Too many failed attempts. Try again in {{retryAfterSeconds}} s.',
    },
    AUTH_EMAIL_TAKEN: {
      title: 'Email already in use',
      description: 'Use a different email address.',
    },
    AUTH_PASSWORD_CHANGE_REQUIRED: {
      title: 'Password change required',
      description: 'Set your own password to continue.',
    },
    AUTH_PASSWORD_UNCHANGED: {
      title: 'Password unchanged',
      description: 'The new password must differ from the temporary one.',
    },
    OPERATOR_NOT_FOUND: {
      title: 'Account Not Found',
      description: 'The account no longer exists.',
    },
    OPERATOR_ROOT_PROTECTED: {
      title: 'Root account is protected',
      description: 'This action cannot be used on the root account.',
    },
    AUTH_RATE_LIMIT_EXCEEDED: {
      title: 'Too Many Requests',
      description: 'Too many attempts detected. Please wait a moment before trying again.',
    },
    AUTH_PASSWORD_MISMATCH: {
      title: 'Password Mismatch',
      description: 'The current password provided is incorrect.',
    },
    AUTH_SESSION_INVALID: {
      title: 'Session Invalid',
      description: 'Your session is invalid or has expired. Please sign in again.',
    },
    AUTH_SESSION_EXPIRED: {
      title: 'Session Expired',
      description: 'Your session has expired or was revoked. Please sign in again.',
    },
    AUTH_SESSION_NOT_FOUND: {
      title: 'Session Not Found',
      description: 'The requested session could not be found or has already been terminated.',
    },
    VALIDATION_FAILED: {
      title: 'Validation Error',
      description: 'Check the values you entered and try again.',
    },
    SERVER_NOT_FOUND: {
      title: 'Server Not Found',
      description: 'Server with ID "{{id}}" could not be found.',
    },
    SERVER_NAME_CONFLICT: {
      title: 'Server Name Conflict',
      description: 'A server named "{{name}}" already exists. Please choose a unique name.',
    },
    SERVER_PORT_COLLISION: {
      title: 'Port Collision Detected',
      description: 'Port {{port}} is already in use by server "{{occupiedBy}}".',
    },
    SERVER_PORTS_NOT_DISTINCT: {
      title: 'Duplicate Server Ports',
      description: 'Game port, query port, and RCON port must all be distinct.',
    },
    SERVER_RUNNING_CONFIG_LOCKED: {
      title: 'Configuration Locked',
      description:
        'Cannot modify server configuration, ports, credentials, or file paths while "{{name}}" is {{status}}.',
    },
    SERVER_SHARED_MODS_LOCKED: {
      title: 'Shared Mods Locked',
      description:
        'Mods are shared between servers. Stop every active server that uses the same mods first: {{name}}.',
    },
    SERVER_RUNNING_DELETE_LOCKED: {
      title: 'Deletion Locked',
      description: 'Cannot delete "{{name}}" while it is {{status}}. Stop the server first.',
    },
    STEAMCMD_START_FAILED: {
      title: 'SteamCMD Could Not Start',
      description:
        'The system could not start the SteamCMD program. Check the SteamCMD path in Steam Settings or install it again.',
    },
    INVALID_STEAMCMD_PATH: {
      title: 'Invalid SteamCMD Path',
      description:
        'The configured SteamCMD executable does not exist or lacks execute permissions.',
    },
    STORAGE_PATH_NOT_WRITABLE: {
      title: 'Storage Path Unwritable',
      description: 'The configured path is not writable or cannot be created.',
    },
    STORAGE_PATH_INVALID: {
      title: 'Invalid Storage Path',
      description:
        'The provided storage path is invalid or contains forbidden traversal sequences.',
    },
    INSUFFICIENT_STORAGE_SPACE: {
      title: 'Insufficient Disk Space',
      description: 'The target volume has less than the minimum required storage capacity.',
    },
    STEAM_USERNAME_REQUIRED: {
      title: 'Username Required',
      description: 'A Steam username must be provided when Dedicated Account mode is selected.',
    },
    VAULT_ENCRYPTION_FAILED: {
      title: 'Encryption Failed',
      description: 'Failed to encrypt credentials using the appliance vault key.',
    },
    VAULT_KEY_UNAVAILABLE: {
      title: 'Vault Key Unavailable',
      description: 'The master vault encryption key is unavailable or failed verification.',
    },
    SESSION_CLEAR_FAILED: {
      title: 'Session Purge Failed',
      description:
        'Could not remove cached session tokens due to a filesystem lock or permission issue.',
    },
    STEAM_PASSWORD_REJECTED: {
      title: 'Steam Password Rejected',
      description:
        'Steam did not accept the stored password. Update the password and sign in again.',
    },
    STEAM_LOGIN_FAILED: {
      title: 'Steam Sign-in Failed',
      description: 'Steam refused the sign-in. Reason: {{reason}}',
    },
    CHALLENGE_NOT_FOUND_OR_EXPIRED: {
      title: 'Challenge Expired',
      description: 'The Steam Guard challenge session was not found or has timed out.',
    },
    CHALLENGE_PROCESS_INVALID: {
      title: 'SteamCMD Process Inactive',
      description: 'The underlying SteamCMD process has terminated or cannot receive input.',
    },
    TASK_CONCURRENCY_CONFLICT: {
      title: 'Task Conflict',
      description: 'Another SteamCMD operation or diagnostic task is currently active.',
    },
    INTERNAL_SERVER_ERROR: {
      title: 'Internal Server Error',
      description: 'An unexpected error occurred on the server. Please try again.',
    },
    MOD_NOT_FOUND: {
      title: 'Mod Not Found',
      description: 'The requested mod could not be found on this server.',
    },
    MOD_ALREADY_INSTALLED: {
      title: 'Mod Already Installed',
      description: 'Mod "{{identifier}}" is already configured on this server.',
    },
    MOD_REORDER_INVALID: {
      title: 'Invalid Load Order',
      description: 'The submitted mod load order does not match the current server mod list.',
    },
    STEAM_WORKSHOP_INVALID_INPUT: {
      title: 'Invalid Workshop Input',
      description: 'Enter a numeric Workshop ID or a valid steamcommunity.com Workshop URL.',
    },
    STEAM_WORKSHOP_NOT_FOUND: {
      title: 'Workshop Item Not Found',
      description: 'Steam Workshop item "{{workshopId}}" was not found or is private.',
    },
    STEAM_WORKSHOP_API_ERROR: {
      title: 'Steam Workshop Unavailable',
      description: 'Could not retrieve metadata from the Steam Workshop API. Please try again.',
    },
    STEAM_WEB_API_KEY_REQUIRED: {
      title: 'Steam Web API Key Required',
      description: 'Configure a Steam Web API Key in Steam Settings to search the Workshop.',
    },
    CONFIG_PATH_INVALID: {
      title: 'Invalid Config Path',
      description:
        'One or more configuration paths failed containment checks or point to a symlink.',
    },
    CONFIG_WRITE_FAILED: {
      title: 'Config Write Failed',
      description:
        'Unable to atomically write DayZ configuration files to disk. Check filesystem permissions.',
    },
    CONFIG_BACKUP_FAILED: {
      title: 'Config Backup Failed',
      description:
        'Pre-commit backup failed before modifying configuration files. Disk files remain untouched.',
    },
    CONFIG_RCON_PASSWORD_REQUIRED: {
      title: 'RCON Password Required',
      description: 'Configure a BattlEye RCON password before generating the BattlEye RCON file.',
    },
    CONFIG_EDIT_LOCKED: {
      title: 'Configuration Being Edited',
      description: 'serverDZ.cfg is being edited by {{holderName}}. Try again when they finish.',
    },
    CONFIG_LOCK_NOT_HELD: {
      title: 'Edit Lock Lost',
      description:
        'This editor no longer holds the serverDZ.cfg edit lock. Your changes were not written.',
    },
    CONFIG_HASH_MISMATCH: {
      title: 'File Changed on Disk',
      description:
        'serverDZ.cfg was modified after it was loaded. Reload the file before writing again.',
    },
    CONFIG_VALIDATION_FAILED: {
      title: 'Configuration Invalid',
      // `description` is the form used when no count is passed; every API error keeps one.
      description: '{{count}} errors block saving. Line {{firstLine}}: {{firstMessage}}',
      description_one: '{{count}} error blocks saving. Line {{firstLine}}: {{firstMessage}}',
      description_other: '{{count}} errors block saving. Line {{firstLine}}: {{firstMessage}}',
    },
    CONFIG_FILE_TOO_LARGE: {
      title: 'Configuration Too Large',
      description: 'serverDZ.cfg must not exceed 64 KB.',
    },
    CONFIG_FILE_EXISTS: {
      title: 'Configuration Already Exists',
      description: 'serverDZ.cfg already exists. Reload to edit the existing file.',
    },
    CONFIG_FILE_MISSING: {
      title: 'Configuration Missing',
      description: 'serverDZ.cfg does not exist. Create it from the template first.',
    },
    CONFIG_REVISION_NOT_FOUND: {
      title: 'Revision Not Found',
      description: 'The selected serverDZ.cfg revision no longer exists.',
    },
    SERVER_CONFIG_EDIT_IN_PROGRESS: {
      title: 'Configuration Being Edited',
      description: 'serverDZ.cfg is being edited by {{holderName}}. Wait until editing ends.',
    },
    SERVER_ALREADY_RUNNING: {
      title: 'Server Already Running',
      description: '"{{name}}" is already running.',
    },
    SERVER_TRANSITION_IN_PROGRESS: {
      title: 'Server Busy',
      description: '"{{name}}" is {{status}}. Wait until it finishes.',
    },
    SERVER_NOT_RUNNING: {
      title: 'Server Not Running',
      description: '"{{name}}" has no running process to stop.',
    },
    SERVER_LAUNCH_NOT_READY: {
      title: 'Cannot Start Server',
      description: '{{reason}}',
    },
    SERVER_START_FAILED: {
      title: 'Server Failed to Start',
      description: '{{reason}}',
    },
    SERVER_STOP_FAILED: {
      title: 'Server Failed to Stop',
      description: '{{reason}}',
    },
    SERVER_LOG_FILE_INVALID: {
      title: 'Invalid Log File',
      description: 'The requested log file is not a valid log file in the profiles directory.',
    },
    SERVER_LOG_NOT_FOUND: {
      title: 'Log File Not Found',
      description: 'The log file "{{file}}" no longer exists for "{{name}}".',
    },
    SERVER_LOG_SEARCH_REGEX_INVALID: {
      title: 'Invalid Search Regex',
      description: 'The search pattern is not a valid regular expression.',
    },
    SERVER_LOG_STREAM_LIMIT: {
      title: 'Too Many Live Log Streams',
      description: 'Too many live log streams are open. Close one and try again.',
    },
    SERVER_LOG_CLEANUP_IN_PROGRESS: {
      title: 'Log Cleanup Already Running',
      description: 'A log cleanup or restore is already running for this server.',
    },
    SERVER_LOG_ARCHIVE_INVALID: {
      title: 'Invalid Log Archive',
      description: 'The log archive name or content is not valid.',
    },
    SERVER_LOG_ARCHIVE_NOT_FOUND: {
      title: 'Archive Not Found',
      description: 'The requested log archive could not be found on disk.',
    },
    STEAMCMD_INSTALL_FAILED: {
      title: 'SteamCMD Installation Failed',
      description: '{{message}}',
    },
    STEAM_WORKSHOP_PATH_NOT_CONFIGURED: {
      title: 'Workshop Path Not Configured',
      description: 'Configure the Workshop Staging Path in Steam Settings before downloading mods.',
    },
    SERVER_STOP_ALREADY_PENDING: {
      title: 'Stop Already Scheduled',
      description:
        'A stop is already scheduled for "{{name}}". Cancel it before scheduling another.',
    },
    SERVER_STOP_NOT_PENDING: {
      title: 'No Scheduled Stop',
      description: '"{{name}}" has no scheduled stop to cancel.',
    },
    SERVER_STEAMCMD_TASK_RUNNING: {
      title: 'SteamCMD Task Running',
      description:
        'Cannot start or change "{{name}}" while a SteamCMD update, download or verification is changing its files. Wait for it to finish.',
    },
    SERVER_BACKUP_NOT_STOPPED: {
      title: 'Server Is Running',
      description:
        'Stop "{{name}}" and every server that shares its folders before backing up, restoring or wiping it.',
    },
    SERVER_BACKUP_IN_PROGRESS: {
      title: 'Backup in Progress',
      description:
        '"{{name}}" cannot be started or changed while a backup is running. Wait for it to finish.',
    },
    MODULE_UNAVAILABLE: {
      title: 'Module Unavailable',
      description: 'This module is not available on this server.',
    },
    SERVER_BACKUP_UNSAFE_LINK: {
      title: 'Backup Refused: Unsafe Link',
      description: "'{{path}}' points outside the install folder.",
    },
    SERVER_BACKUP_NESTED_LINK: {
      title: 'Backup Refused: Link Inside a Folder',
      description:
        '"{{path}}" is a link. Mission and profile folders cannot be backed up while they hold links. Replace it with a real folder or file, or remove it.',
    },
    SERVER_BACKUP_TOO_LARGE: {
      title: 'Backup Too Large',
      description: 'The server files do not fit into one backup archive.',
    },
    SERVER_BACKUP_NO_SPACE: {
      title: 'Not Enough Disk Space',
      description:
        "Free some disk space on the Aegis data drive or the server's drive and try again.",
    },
    SERVER_BACKUP_FILE_UNREADABLE: {
      title: 'Backup Failed: Unreadable File',
      description: "Cannot read '{{path}}'.",
    },
    SERVER_BACKUP_FILES_CHANGED: {
      title: 'Backup Failed: Files Changed',
      description: "'{{path}}' changed while the backup was running.",
    },
    SERVER_BACKUP_VERIFY_FAILED: {
      title: 'Backup Failed Verification',
      description: 'The archive did not match the server files, so it was deleted.',
    },
    SERVER_RESTORE_IN_PROGRESS: {
      title: 'Restore in Progress',
      description:
        '"{{name}}" cannot be started or changed while a restore is running. Wait for it to finish.',
    },
    SERVER_WIPE_IN_PROGRESS: {
      title: 'Wipe in Progress',
      description:
        '"{{name}}" cannot be started or changed while a wipe is running. Wait for it to finish.',
    },
    SERVER_SWAP_INCOMPLETE: {
      title: 'Server Files Need Recovery',
      description:
        'A file change on "{{name}}" is unfinished, so it cannot be started or changed. Close programs using its files and restart Aegis. Safety backup: {{backup}}.',
    },
    SERVER_SWAP_FAILED: {
      title: 'File Change Failed',
      description: 'Could not replace or delete "{{path}}". The server files are as before.',
    },
    SERVER_BACKUP_NOT_FOUND: {
      title: 'Backup Not Found',
      description: 'It may have been deleted. Refresh the list.',
    },
    SERVER_BACKUP_IN_USE: {
      title: 'Backup in Use',
      description:
        '"{{name}}" is needed by a running or unfinished file change and was not deleted.',
    },
    SERVER_BACKUP_DAMAGED: {
      title: 'Backup Is Damaged',
      description: 'It cannot be read or does not match its file list. No server file was changed.',
    },
    SERVER_BACKUP_UNSUPPORTED_VERSION: {
      title: 'Unsupported Backup Format',
      description: 'This version of Aegis cannot restore it. No server file was changed.',
    },
    SERVER_BACKUP_FOREIGN: {
      title: 'Backup of Another Server',
      description: 'It cannot be restored here. No server file was changed.',
    },
    SERVER_BACKUP_UNSAFE_PATH: {
      title: 'Restore Refused: Unsafe Path',
      description: '"{{path}}" may not be written. No server file was changed.',
    },
    SERVER_BACKUP_PROFILE_MISMATCH: {
      title: 'Different Profiles Folder',
      description:
        'The backup uses another profiles folder than this server. No server file was changed.',
    },
    SERVER_WIPE_NOTHING: {
      title: 'Nothing to Wipe',
      description: 'The current mission has no storage folder.',
    },
    SERVER_LINKED_FOLDER: {
      title: 'Wipe Refused: Linked Folder',
      description: '"{{path}}" is a link to another folder. Nothing was deleted.',
    },
    SERVER_BACKUP_DELETE_FAILED: {
      title: 'Backup Not Deleted',
      description: 'Could not delete: {{name}}.',
    },
    SERVER_RCON_NOT_CONFIGURED: {
      title: 'RCON Not Configured',
      description:
        '"{{name}}" has no BattlEye RCON password, so it cannot be stopped safely. Set one in Server Settings or use force-stop.',
    },
    SERVER_RCON_UNREACHABLE: {
      title: 'RCON Unreachable',
      description:
        'Could not reach BattlEye RCON for "{{name}}" ({{reason}}). Nothing was stopped; force-stop is still available.',
    },
    SERVER_RCON_LOGIN_FAILED: {
      title: 'RCON Login Failed',
      description:
        'BattlEye rejected the RCON password for "{{name}}". Nothing was stopped; check the RCON password or use force-stop.',
    },
    RESTART_SCHEDULE_NOT_FOUND: {
      title: 'Restart Schedule Not Found',
      description: 'The selected restart schedule no longer exists.',
    },
    RESTART_SCHEDULE_TIME_CONFLICT: {
      title: 'Restart Time Already Scheduled',
      description: 'A restart at {{timeOfDay}} is already scheduled for "{{name}}".',
    },
    PLAYER_NOT_IN_SLOT: {
      title: 'Player is no longer there',
      description: 'Nothing was sent. The player left or the slot holds someone else.',
    },
    BAN_ALREADY_EXISTS: {
      title: 'Player Already Banned',
      description: 'A ban entry for this GUID or IP address already exists in bans.txt.',
    },
    BAN_NOT_FOUND: {
      title: 'Ban Entry Not Found',
      description: 'The selected ban entry was already removed or no longer exists.',
    },
    WHITELIST_ENTRY_EXISTS: {
      title: 'Player Already Whitelisted',
      description: 'This Steam64 or Bohemia UID is already listed in whitelist.txt.',
    },
    WHITELIST_ENTRY_NOT_FOUND: {
      title: 'Whitelist Entry Not Found',
      description: 'The selected player ID was already removed from whitelist.txt.',
    },
  },
  validation: {
    REQUIRED: 'This field is required.',
    STRING_TOO_SHORT: 'Must be at least {{min}} characters.',
    STRING_TOO_LONG: 'Must be at most {{max}} characters.',
    NUMBER_TOO_SMALL: 'Port must be between {{min}} and 65535.',
    NUMBER_TOO_LARGE: 'Port must be between 1024 and {{max}}.',
    INVALID_UUID: 'Invalid ID format. Must be a valid UUID.',
    PORTS_NOT_DISTINCT: 'Game port, query port, and RCON port must all be distinct.',
    SERVER_NAME_CONFLICT: 'A server named "{{name}}" already exists.',
    SERVER_PORT_COLLISION: 'Port {{port}} is already in use by server "{{occupiedBy}}".',
    QUERY_PORT_CFG_IN_USE:
      'Server "{{name}}" is running from this folder and shares its serverDZ.cfg. Stop it, or leave this field empty.',
    QUERY_PORT_CFG_COLLISION:
      'serverDZ.cfg sets steamQueryPort {{port}}, which server "{{occupiedBy}}" already uses. Enter another port.',
    QUERY_PORT_CFG_NOT_DISTINCT:
      "serverDZ.cfg sets steamQueryPort {{port}}, which is this server's game or RCON port. Enter another port.",
    PATH_TRAVERSAL_FORBIDDEN: 'Path traversal (..) is not permitted.',
    PATH_NULL_BYTES_FORBIDDEN: 'Null bytes are forbidden in paths.',
    PATH_INVALID_CHARS: 'Path contains invalid filesystem characters.',
    PATH_INVALID_COLON: 'Colons are only permitted in Windows drive letter prefixes.',
    INVALID_TYPE: 'Invalid value provided.',
    INVALID_VALUE: '{{message}}',
    // Steam path checks run on the host; the server message names the exact problem and path.
    INVALID_STEAMCMD_PATH: '{{message}}',
    STORAGE_PATH_INVALID: '{{message}}',
    STORAGE_PATH_NOT_WRITABLE: '{{message}}',
    INSUFFICIENT_STORAGE_SPACE: '{{message}}',
    AUTH_PASSWORD_MISMATCH: 'Current password is incorrect.',
    AUTH_USERNAME_TAKEN: 'This username is already taken',
    AUTH_EMAIL_TAKEN: 'This email is already used by another account',
    AUTH_PASSWORD_UNCHANGED: 'The new password must differ from the temporary one',
    RESTART_SCHEDULE_TIME_CONFLICT: 'A restart at {{timeOfDay}} is already scheduled.',
  },
  clientErrors: {
    CONNECTION_LOST: {
      title: 'Connection problem',
      description: 'Cannot reach the Aegis server. Check that it is running, then try again.',
    },
    REQUEST_TIMED_OUT: {
      title: 'No answer in time',
      description:
        'The server did not answer in time. The action may still be running. Check before trying again.',
    },
    UNEXPECTED_RESPONSE: {
      title: 'Unexpected response',
      description:
        'The Aegis server sent an answer the app cannot read. Try again, and check any proxy in front of the server.',
    },
  },
  notifications: {
    MODULE_STATE_SAVED: {
      title: 'Module updated',
      description: '{{name}}: mode set to {{state}}.',
    },
    CONNECTION_RESTORED: {
      title: 'Connection restored',
      description: 'The Aegis server is reachable again.',
    },
    SERVER_CREATED: {
      title: 'Server Created',
      description: 'Server "{{name}}" has been created successfully.',
    },
    SERVER_INSTALL_PATH_MISSING: {
      title: 'Install folder not found',
      description:
        'The folder "{{path}}" does not exist yet. The server is saved; prepare it later.',
    },
    SERVER_EXECUTABLE_MISSING: {
      title: 'Server files not found',
      description:
        '"{{path}}" has no DayZ server executable yet. The server is saved; install the server files later.',
    },
    SERVER_UPDATED: {
      title: 'Settings Saved',
      description: 'Configuration for "{{name}}" has been updated successfully.',
    },
    SERVER_CONFIG_SAVED: {
      title: 'serverDZ.cfg Saved',
      description: 'serverDZ.cfg for "{{name}}" was validated and written to disk.',
    },
    SERVER_CONFIG_CREATED: {
      title: 'serverDZ.cfg Created',
      description: 'serverDZ.cfg for "{{name}}" was created from the Aegis template.',
    },
    SERVER_CONFIG_RESTORED: {
      title: 'Revision Restored',
      description: 'The selected revision of serverDZ.cfg for "{{name}}" was written to disk.',
    },
    SERVER_DELETED: {
      title: 'Server Deleted',
      description: 'Server "{{name}}" has been removed from Aegis.',
    },
    SERVER_START_REQUESTED: {
      title: 'Server Starting',
      description: '"{{name}}" is starting. Its status updates live.',
    },
    SERVER_STOP_REQUESTED: {
      title: 'Server Stopping',
      description: '"{{name}}" is saving the world and shutting down. Its status updates live.',
    },
    SERVER_STOP_SCHEDULED: {
      title: 'Stop Scheduled',
      description: '"{{name}}" stops at {{time}}. Players have been warned.',
    },
    SERVER_STOP_CANCELLED: {
      title: 'Scheduled Stop Cancelled',
      description: '"{{name}}" keeps running. Players have been told.',
    },
    SERVER_RESTART_REQUESTED: {
      title: 'Server Restarting',
      description:
        '"{{name}}" is saving the world and starts again once it has stopped. Its status updates live.',
    },
    SERVER_RESTART_SCHEDULED: {
      title: 'Restart Scheduled',
      description: '"{{name}}" restarts at {{time}}. Players have been warned.',
    },
    SERVER_RESTART_CANCELLED: {
      title: 'Scheduled Restart Cancelled',
      description: '"{{name}}" keeps running. Players have been told.',
    },
    RESTART_SCHEDULE_ADDED: {
      title: 'Restart Time Added',
      description: 'The server restarts every day at {{time}}.',
    },
    RESTART_SCHEDULE_ENABLED: {
      title: 'Restart Time Switched On',
      description: 'The daily restart at {{time}} is on.',
    },
    RESTART_SCHEDULE_DISABLED: {
      title: 'Restart Time Switched Off',
      description: 'The daily restart at {{time}} is off.',
    },
    RESTART_SCHEDULE_BACKUP_ENABLED: {
      title: 'Restart backup switched on',
      description: 'The {{time}} restart now takes a backup.',
    },
    RESTART_SCHEDULE_BACKUP_DISABLED: {
      title: 'Restart backup switched off',
      description: 'The {{time}} restart takes no backup.',
    },
    RESTART_SCHEDULE_DELETED: {
      title: 'Restart Time Removed',
      description: 'The daily restart at {{time}} has been removed.',
    },
    PLAYER_MESSAGE_SENT: {
      title: 'Message Sent',
      description: 'The message was sent to the server.',
    },
    PLAYER_KICKED: {
      title: 'Player Kicked',
      description: '{{name}} was kicked from the server.',
    },
    PLAYER_BANNED: {
      title: 'Player Banned',
      description: '{{name}} was banned.',
    },
    BAN_SAVED_RELOADED: {
      title: 'Ban Added',
      description: '{{target}} was banned. BattlEye reloaded the bans.',
    },
    BAN_SAVED: {
      title: 'Ban Saved',
      description: '{{target}} was banned. The ban is saved to bans.txt.',
    },
    BAN_SAVED_NOT_RELOADED: {
      title: 'Ban Saved, Not Reloaded',
      description: '{{target}} is saved as banned, but the running server did not reload bans.',
    },
    BAN_LIFTED_RELOADED: {
      title: 'Ban Lifted',
      description: 'Ban lifted. BattlEye reloaded the bans.',
    },
    BAN_LIFTED: {
      title: 'Ban Lifted',
      description: 'Ban lifted. The change is saved to bans.txt.',
    },
    BAN_LIFTED_NOT_RELOADED: {
      title: 'Lift Saved, Not Reloaded',
      description: 'The lift is saved, but the running server did not reload bans.',
    },
    WHITELIST_ADDED: {
      title: 'Added to Whitelist',
      description: 'Player added to whitelist.txt.',
    },
    WHITELIST_BULK_ADDED: {
      title: 'Added to Whitelist',
      description: 'Entries added to whitelist.txt: {{added}}. Already listed: {{skipped}}.',
    },
    WHITELIST_REMOVED: {
      title: 'Removed from Whitelist',
      description: 'Entry removed from whitelist.txt.',
    },
    SERVER_FORCE_STOPPED: {
      title: 'Server Force-Stopped',
      description: '"{{name}}" was killed. Progress since its last save was not kept.',
    },
    STEAM_SETTINGS_UPDATED: {
      title: 'Steam Settings Saved',
      description: 'Steam configuration and paths have been updated successfully.',
    },
    STEAM_SESSION_CLEARED: {
      title: 'Session Tokens Cleared',
      description: 'Cached SteamCMD SSFN and VDF credentials have been removed.',
    },
    STEAM_AUTH_SUCCESS: {
      title: 'Steam Account Authenticated',
      description: 'Steam account authenticated successfully.',
    },
    STEAM_CHALLENGE_SUBMITTED: {
      title: 'Challenge Code Submitted',
      description: 'Steam Guard verification code has been submitted to SteamCMD.',
    },
    STEAM_CHALLENGE_ABORTED: {
      title: 'Challenge Aborted',
      description: 'Steam Guard authentication challenge was cancelled.',
    },
    STEAM_DIAGNOSTICS_COMPLETED: {
      title: 'Diagnostics Completed',
      description: 'Steam connection and path diagnostics have finished.',
    },
    MOD_ADDED: {
      title: 'Mod Added',
      description: '"{{name}}" has been added to the server mod list.',
    },
    MODS_BATCH_ADDED: {
      title: 'Mods Imported',
      description_one: 'Added {{count}} mod to the server ({{skippedCount}} skipped).',
      description_other: 'Added {{count}} mods to the server ({{skippedCount}} skipped).',
    },
    MODS_PRESET_REPLACED: {
      title: 'Workshop Mods Replaced',
      // One sentence; each count picks its own plural form through a nested fragment.
      description:
        'Replaced the Workshop mods: $t(notifications.MODS_PRESET_REPLACED.added, {"count": {{addedCount}} }), $t(notifications.MODS_PRESET_REPLACED.kept, {"count": {{keptCount}} }), $t(notifications.MODS_PRESET_REPLACED.removed, {"count": {{removedCount}} }).',
      added_one: '{{count}} mod added',
      added_other: '{{count}} mods added',
      kept_one: '{{count}} mod kept',
      kept_other: '{{count}} mods kept',
      removed_one: '{{count}} mod removed',
      removed_other: '{{count}} mods removed',
    },
    MOD_UPDATED: {
      title: 'Mod Updated',
      description: 'Configuration for "{{name}}" has been saved.',
    },
    MOD_DELETED: {
      title: 'Mod Removed',
      description: '"{{name}}" has been removed from the server mod list.',
    },
    MODS_REORDERED: {
      title: 'Load Order Saved',
      description: 'Mod load order has been updated.',
    },
    MOD_UPDATES_CHECKED: {
      title: 'Update Check Complete',
      description_one: 'Checked Steam Workshop metadata. {{count}} update available.',
      description_other: 'Checked Steam Workshop metadata. {{count}} updates available.',
    },
    MOD_MARKED_SYNCED: {
      title: 'Marked as Synced',
      description: '"{{name}}" is now marked as up to date.',
    },
    MOD_ENABLED: {
      title: 'Mod Enabled',
      description: '"{{name}}" is now enabled for server launch.',
    },
    MOD_DISABLED: {
      title: 'Mod Disabled',
      description: '"{{name}}" has been disabled.',
    },
    MOD_PRESET_EXPORTED: {
      title: 'Preset Exported',
      description_one: 'Exported {{count}} mod to {{filename}}.',
      description_other: 'Exported {{count}} mods to {{filename}}.',
    },
    PROFILE_UPDATED: {
      title: 'Profile Updated',
      description: 'Your identity and regional preferences have been saved.',
    },
    ROOT_ACCOUNT_CREATED: {
      title: 'Root account created',
      description: 'You are signed in as root.',
    },
    PASSWORD_ROTATED: {
      title: 'Password Rotated',
      description: 'Your password was updated and all other active sessions have been invalidated.',
    },
    SESSION_REVOKED: {
      title: 'Session Terminated',
      description: 'The device session has been revoked.',
    },
    OTHER_SESSIONS_REVOKED: {
      title: 'Sessions Terminated',
      description_one: 'Terminated {{count}} other session.',
      description_other: 'Terminated {{count}} other sessions.',
    },
    BACKUP_STARTED: {
      title: 'Backup started',
      description: 'The server cannot be started or changed until it finishes.',
    },
    BACKUP_CANCELLED: {
      title: 'Backup cancelled',
      description: 'The unfinished archive is removed.',
    },
    RESTORE_STARTED: {
      title: 'Restore started',
      description: 'The server cannot be started or changed until it finishes.',
    },
    WIPE_STARTED: {
      title: 'Wipe started',
      description: 'The server cannot be started or changed until it finishes.',
    },
    RESTORE_CANCELLED: {
      title: 'Restore cancelled',
      description: 'No server file was changed.',
    },
    WIPE_CANCELLED: {
      title: 'Wipe cancelled',
      description: 'Nothing was deleted.',
    },
    BACKUPS_DELETED: {
      title: 'Backups deleted',
      description_one: 'Deleted {{count}} backup.',
      description_other: 'Deleted {{count}} backups.',
    },
    BACKUP_RETENTION_SAVED: {
      title: 'Cleanup setting saved',
      description: 'It applies after the next successful backup.',
    },
    OPERATOR_CREATED: {
      title: 'Admin created',
      description: '{{username}} can sign in with the temporary password.',
    },
    OPERATOR_DISABLED: {
      title: 'Account disabled',
      description: '{{username}} can no longer sign in.',
    },
    OPERATOR_ENABLED: {
      title: 'Account enabled',
      description: '{{username}} can sign in again.',
    },
    OPERATOR_PASSWORD_RESET: {
      title: 'Password reset',
      description: '{{username}} must set a new password at the next sign-in.',
    },
    OPERATOR_SESSIONS_REVOKED: {
      title: 'Sessions revoked',
      description: '{{username}} is signed out on every device.',
    },
    OPERATOR_DELETED: {
      title: 'Account deleted',
      description: '{{username}} was removed.',
    },
    CURRENT_SESSION_REVOKED: {
      title: 'Signed Out',
      description: 'Your current session was terminated.',
    },
    LOG_ALERTS_CLEARED: {
      title: 'Alerts Cleared',
      description: 'The log alerts were cleared.',
    },
  },
  serverStatus: {
    running: 'Running',
    starting: 'Starting',
    stopping: 'Stopping',
    stopped: 'Stopped',
    failed: 'Failed',
  },
  serverExitReason: {
    start_failed: 'Failed to start',
    crashed: 'Crashed',
    exited_while_offline: 'Exited while Aegis was offline',
    force_stopped: 'Force-stopped',
    stopped: 'Stopped via RCON',
    shutdown_timeout: 'Killed after shutdown timeout',
    stopped_outside: 'Stopped outside Aegis',
  },
  serverAutoStart: {
    gaveUp: 'Gave up restarting',
    notStarted: 'Not started automatically: {{reason}}',
    description: '{{label}}. {{body}} ({{at}})',
    reason: {
      gave_up: 'the restart limit was reached',
      backup: 'a backup was in progress',
      restore: 'a restore was in progress',
      wipe: 'a wipe was in progress',
      unfinished_file_change: 'a file change did not finish',
      steamcmd_task: 'SteamCMD was changing files',
      config_edit: 'serverDZ.cfg was being edited',
      launch_not_ready: 'the launch command is not ready',
      port_in_use: 'the query port already answers',
      state_unknown: 'the server state is unknown',
      start_failed: 'the server did not start',
      other: 'an unexpected error',
    },
    body: {
      gave_up:
        'It failed again after 3 automatic restarts within 10 minutes. Check the logs, then start it from the Start tile.',
      backup: 'A backup was in progress. Start the server when it ends.',
      restore: 'A restore was in progress. Start the server when it ends.',
      wipe: 'A wipe was in progress. Start the server when it ends.',
      unfinished_file_change:
        'A change to the server files did not finish. Resolve it before you start the server.',
      steamcmd_task:
        'A SteamCMD task was changing the server files. Start the server when the task ends.',
      config_edit: 'serverDZ.cfg was being edited. Start the server when editing ends.',
      launch_not_ready:
        'The launch command is not ready. Check the server settings, then start the server.',
      port_in_use:
        'The query port already answers, so a server may already be running. Check the host before you start it.',
      state_unknown:
        'Aegis could not check whether the server is already running. Check the host before you start it.',
      start_failed: 'The server did not start. Check the logs, then start it from the Start tile.',
      other: 'Aegis could not start the server. Try the Start tile to see why.',
    },
  },
  configPathReasons: {
    installPathInvalid: 'The installation folder path is not a valid absolute path on this host.',
    installDirMissing: 'The installation folder does not exist on the host.',
    profilePathInvalid: 'The profile path must be a folder inside the installation folder.',
    fileNameInvalid: 'A configuration file name contains characters that are not allowed.',
    notRegularFile: '{{fileName}} must be a regular file, not a link or a folder.',
    notDirectory: 'A profile or BattlEye folder is a file or a link instead of a folder.',
    outsideInstall: 'A profile or BattlEye folder points outside the installation folder.',
    readFailed: 'serverDZ.cfg could not be read. Check the file permissions.',
    rconPasswordInvalid:
      'The RCON password has characters or a length that BattlEye does not accept.',
    rconBindIpInvalid: 'The RCON bind IP is not a valid IPv4 address.',
  },
  serverFsIssues: {
    PATH_LEXICAL_INVALID:
      'Path contains invalid characters, traversal sequences (..), or exceeds length limits.',
    PATH_PLATFORM_MISMATCH: 'Path format does not match the host operating system platform.',
    INSTALL_PATH_NOT_ABSOLUTE: 'Installation path must be an absolute filesystem path.',
    INSTALL_DIR_MISSING:
      'Server installation directory does not exist or is not accessible on the host.',
    INSTALL_DIR_NOT_READABLE:
      'The installation folder exists but Aegis cannot read it. Check the folder permissions.',
    INSTALL_PATH_NOT_DIRECTORY: 'Server installation path points to a file instead of a directory.',
    EXECUTABLE_MISSING:
      'DayZ dedicated server executable was not found in the installation directory.',
    EXECUTABLE_NOT_FILE: 'DayZ server executable path is not a regular file.',
    EXECUTABLE_NOT_EXECUTABLE:
      'DayZ server binary lacks execute permissions for the Aegis service.',
    PROFILE_PATH_NOT_RELATIVE:
      'Profile path must be relative to the installation directory (e.g. profiles).',
    PROFILE_SYMLINK_ESCAPE: 'Profile path resolves outside the installation directory.',
    PROFILE_DIR_MISSING: 'Profile directory does not exist on the host filesystem.',
    PROFILE_PATH_NOT_DIRECTORY: 'Profile path points to a file instead of a directory.',
    PROFILE_DIR_NOT_WRITABLE: 'Profile directory is not writable by the Aegis service.',
    BATTLEYE_DIR_MISSING: 'BattlEye directory does not exist yet under the profile directory.',
    BATTLEYE_PATH_NOT_DIRECTORY:
      'BattlEye path exists inside the profile directory but is not a directory.',
    BATTLEYE_DIR_NOT_WRITABLE: 'BattlEye directory is not writable by the Aegis service.',
    MPMISSIONS_DIR_MISSING: 'No mpmissions directory was found inside the installation directory.',
    MPMISSIONS_PATH_NOT_DIRECTORY:
      'The mpmissions path inside the installation directory is not a directory.',
    MISSION_PATH_NOT_RELATIVE:
      'Mission path must be relative to the installation directory (e.g. mpmissions\\dayzOffline.chernarusplus).',
    MISSION_DIR_MISSING: 'Configured mission directory does not exist on the host filesystem.',
    MISSION_PATH_NOT_DIRECTORY: 'Configured mission path points to a file instead of a directory.',
    MISSION_SYMLINK_ESCAPE:
      'Mission path resolves outside the permitted DayZ installation directory.',
    MISSION_INIT_SCRIPT_MISSING: 'Mission directory is missing the required init.c entry script.',
    MISSION_ECONOMY_DB_MISSING: 'Mission directory is missing a db/ Central Economy subdirectory.',
  },
};
