import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@aegis/api-contracts';
import { i18n, type TranslationCatalog } from '@aegis/web/core';

type CredentialRules = TranslationCatalog['auth']['validation'];
type CredentialMessageKey =
  | `auth.validation.password.${keyof CredentialRules['password']}`
  | `auth.validation.username.${keyof CredentialRules['username']}`;

const min = PASSWORD_MIN_LENGTH;
const max = PASSWORD_MAX_LENGTH;
const usernameLimits = { min: USERNAME_MIN_LENGTH, max: USERNAME_MAX_LENGTH };

// The contract messages stay English because the server sends them too (R-STR-4).
const CONTRACT_MESSAGE_KEYS = new Map<string, CredentialMessageKey>([
  [`Password must be at least ${min} characters`, 'auth.validation.password.tooShort'],
  [`Password must not exceed ${max} characters`, 'auth.validation.password.tooLong'],
  [`New password must be at least ${min} characters`, 'auth.validation.password.newTooShort'],
  [`New password must not exceed ${max} characters`, 'auth.validation.password.newTooLong'],
  ['Password must contain at least 1 number', 'auth.validation.password.number'],
  ['Password must contain at least 1 lowercase letter', 'auth.validation.password.lowercase'],
  ['Password must contain at least 1 uppercase letter', 'auth.validation.password.uppercase'],
  ['Password must contain at least 1 special symbol', 'auth.validation.password.symbol'],
  ['Whitespace is not permitted in passwords', 'auth.validation.password.whitespace'],
  [
    `Username must be at least ${usernameLimits.min} characters`,
    'auth.validation.username.tooShort',
  ],
  [`Username must not exceed ${usernameLimits.max} characters`, 'auth.validation.username.tooLong'],
  [
    'Username may contain only letters, digits, ".", "_" and "-"',
    'auth.validation.username.invalidCharacters',
  ],
]);

/** A password or username rule message from `@aegis/api-contracts` in the current language. */
export function translateCredentialMessage(message: string): string;
export function translateCredentialMessage(message: string | undefined): string | undefined;
export function translateCredentialMessage(message: string | undefined): string | undefined {
  if (message === undefined) return undefined;
  const key = CONTRACT_MESSAGE_KEYS.get(message);
  if (!key) return message;
  return i18n.t(key, key.startsWith('auth.validation.username.') ? usernameLimits : { min, max });
}
