import {
  PORT_MAX,
  PORT_MIN,
  PUBLIC_ADDRESS_MESSAGE,
  RCON_PASSWORD_MAX_LENGTH,
  RCON_PASSWORD_MIN_LENGTH,
  SERVER_NAME_MAX_LENGTH,
} from '@aegis/api-contracts';
import { i18n, type TranslationCatalog } from '@aegis/web/core/i18n';

type ServerRules = TranslationCatalog['serverSettings']['validation'];
type ServerMessageKey =
  | 'serverSettings.validation.portRange'
  | 'serverSettings.validation.rconIp'
  | 'serverSettings.validation.publicAddress'
  | `serverSettings.validation.serverName.${keyof ServerRules['serverName']}`
  | `serverSettings.validation.rconPassword.${keyof ServerRules['rconPassword']}`;

// The contract messages stay English because the server sends them too (R-STR-4).
const CONTRACT_MESSAGE_KEYS = new Map<string, ServerMessageKey>([
  [
    'Control characters (CR, LF, null bytes) are forbidden',
    'serverSettings.validation.serverName.controlCharacters',
  ],
  [
    `RCON password must be between ${RCON_PASSWORD_MIN_LENGTH} and ${RCON_PASSWORD_MAX_LENGTH} characters`,
    'serverSettings.validation.rconPassword.length',
  ],
  [
    'RCON password must use printable ASCII characters without whitespace, quotes, or backslashes',
    'serverSettings.validation.rconPassword.characters',
  ],
  ['RCON IP must be a valid IPv4 address (e.g. 127.0.0.1)', 'serverSettings.validation.rconIp'],
  [PUBLIC_ADDRESS_MESSAGE, 'serverSettings.validation.publicAddress'],
]);

const PARAMS: Partial<Record<ServerMessageKey, Record<string, number>>> = {
  'serverSettings.validation.portRange': { min: PORT_MIN, max: PORT_MAX },
  'serverSettings.validation.serverName.tooLong': { max: SERVER_NAME_MAX_LENGTH },
  'serverSettings.validation.rconPassword.length': {
    min: RCON_PASSWORD_MIN_LENGTH,
    max: RCON_PASSWORD_MAX_LENGTH,
  },
};

function translate(key: ServerMessageKey): string {
  return i18n.t(key, PARAMS[key] ?? {});
}

/** The port range message in the current language. */
export function portRangeMessage(): string {
  return translate('serverSettings.validation.portRange');
}

/**
 * A server name, address or RCON password issue from `@aegis/api-contracts` in the current
 * language. The name's `too_big` rule is the only one without a contract message.
 */
export function translateServerIssue(
  issue: { code: string; message: string },
  field: 'name' | 'rconPassword' | 'rconIp' | 'publicAddress',
): string {
  const key = CONTRACT_MESSAGE_KEYS.get(issue.message);
  if (key) return translate(key);
  if (field === 'name' && issue.code === 'too_big') {
    return translate('serverSettings.validation.serverName.tooLong');
  }
  return issue.message;
}
