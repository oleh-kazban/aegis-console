import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PASSWORD_HASH_COST = { N: 16384, r: 8, p: 1, keyLength: 64 } as const;

const MIN_N = 1024;
const MAX_N = 32768;
const MAX_R = 8;
const MAX_P = 2;
const MAX_KEY_BYTES = 128;

interface ParsedHash {
  legacy: boolean;
  salt: string;
  key: Buffer;
  N: number;
  r: number;
  p: number;
}

function scryptOptions(N: number, r: number, p: number) {
  return { N, r, p, maxmem: 256 * N * r + 128 * r * p };
}

function parseNumber(value: string): number {
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

/** Reads a stored hash; null when it is neither the v1 format nor the legacy `salt:key`. */
function parseStoredHash(storedHash: string): ParsedHash | null {
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 6) return null;
    const [, nText, rText, pText, salt, keyHex] = parts;
    const N = parseNumber(nText);
    const r = parseNumber(rText);
    const p = parseNumber(pText);
    const validN = Number.isInteger(N) && N >= MIN_N && N <= MAX_N && (N & (N - 1)) === 0;
    const validRp = r >= 1 && r <= MAX_R && p >= 1 && p <= MAX_P;
    const validSalt = /^[0-9a-f]{32}$/.test(salt);
    const validKey = /^(?:[0-9a-f]{2})+$/.test(keyHex) && keyHex.length <= MAX_KEY_BYTES * 2;
    if (!validN || !validRp || !validSalt || !validKey) return null;
    return { legacy: false, salt, key: Buffer.from(keyHex, 'hex'), N, r, p };
  }
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return null;
  return { legacy: true, salt, key: Buffer.from(key, 'hex'), N: 16384, r: 8, p: 1 };
}

export function hashPassword(password: string): string {
  const { N, r, p, keyLength } = PASSWORD_HASH_COST;
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, keyLength, scryptOptions(N, r, p));

  return `scrypt$${N}$${r}$${p}$${salt}$${derivedKey.toString('hex')}`;
}

/**
 * Stored hash that no password verifies: it has no `salt:key` shape, so `verifyPassword`
 * returns false before any scrypt call.
 */
export const UNUSABLE_PASSWORD_HASH = '!';

function verifyParsed(password: string, { legacy, salt, key, N, r, p }: ParsedHash): boolean {
  try {
    // A legacy key is always 64 bytes: a shorter stored key must not weaken the comparison.
    const derivedKey = crypto.scryptSync(
      password,
      salt,
      legacy ? PASSWORD_HASH_COST.keyLength : key.length,
      scryptOptions(N, r, p),
    );
    return key.length === derivedKey.length && crypto.timingSafeEqual(key, derivedKey);
  } catch {
    // scrypt rejected the stored parameters: the password does not verify.
    return false;
  }
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parsed = parseStoredHash(storedHash);
  return parsed !== null && verifyParsed(password, parsed);
}

/** True for a legacy hash or a v1 hash made at an older cost; false for the unusable or a malformed one. */
export function needsRehash(storedHash: string): boolean {
  const parsed = parseStoredHash(storedHash);
  if (!parsed) return false;
  const { N, r, p } = PASSWORD_HASH_COST;
  return parsed.legacy || parsed.N !== N || parsed.r !== r || parsed.p !== p;
}

let dummyHash: string | undefined;

// A cost change must derive the dummy at the oldest cost still stored, or unknown logins get faster than known ones.
function dummyPasswordHash(): string {
  dummyHash ??= hashPassword(crypto.randomBytes(32).toString('hex'));
  return dummyHash;
}

/** Derives the dummy hash now, so the first unknown login does not pay for it. */
export function warmPasswordWork(): void {
  dummyPasswordHash();
}

/**
 * Like `verifyPassword`, but every call runs exactly one scrypt: an unknown login (undefined),
 * a locked account or a malformed hash is checked against a dummy hash and answers false.
 */
export function verifyPasswordEqualWork(password: string, storedHash: string | undefined): boolean {
  const parsed = storedHash === undefined ? null : parseStoredHash(storedHash);
  if (parsed) return verifyParsed(password, parsed);
  verifyPassword(password, dummyPasswordHash());
  return false;
}

export function deriveVaultKey(secret: string): Buffer {
  return crypto.scryptSync(secret, 'dsm-vault-salt-v1', 32);
}

function normalizeKey(secretKey: string | Buffer): Buffer {
  if (Buffer.isBuffer(secretKey)) {
    return secretKey.length === 32 ? secretKey : deriveVaultKey(secretKey.toString('utf8'));
  }
  if (typeof secretKey === 'string') {
    if (secretKey.length === 64 && /^[0-9a-fA-F]+$/.test(secretKey)) {
      return Buffer.from(secretKey, 'hex');
    }
    return deriveVaultKey(secretKey);
  }
  throw new Error('Invalid secretKey type');
}

export function encryptVaultSecret(plaintext: string, secretKey: string | Buffer): string {
  const key = normalizeKey(secretKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
  ciphertext += cipher.final('hex');
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext}`;
}

export function decryptVaultSecret(envelope: string, secretKey: string | Buffer): string {
  const parts = envelope.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid vault secret envelope format');
  }
  const [ivHex, authTagHex, ciphertextHex] = parts;
  const key = normalizeKey(secretKey);
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

export function verifyVaultKey(secretKey: string | Buffer): boolean {
  try {
    const key = normalizeKey(secretKey);
    if (key.length !== 32) return false;
    const testSecret = 'dsm-test-secret-vector';
    const encrypted = encryptVaultSecret(testSecret, key);
    const decrypted = decryptVaultSecret(encrypted, key);
    return decrypted === testSecret;
  } catch {
    // A key that cannot encrypt and decrypt the test vector is not usable.
    return false;
  }
}

function resolveEnvVaultKey(): Buffer | null {
  const steamKey = process.env.STEAM_VAULT_KEY?.trim();
  if (steamKey) return normalizeKey(steamKey);
  const dsmKey = process.env.DSM_VAULT_KEY?.trim();
  if (dsmKey) return normalizeKey(dsmKey);
  return null;
}

function readExistingKeyFile(keyPath: string): Buffer | null {
  try {
    const content = fs.readFileSync(keyPath, 'utf8').trim();
    if (content.length > 0) {
      return normalizeKey(content);
    }
  } catch {
    // Key file not present or unreadable
  }
  return null;
}

function isNodeErrorWithCode(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: string }).code === code
  );
}

let configuredKeyDir: string | undefined;

/** Sets the folder that holds `.vault.key`; called once at start. */
export function configureVaultKeyDir(dir: string): void {
  configuredKeyDir = dir;
}

export function resolveVaultKey(customKeyDir?: string): Buffer {
  const envKey = resolveEnvVaultKey();
  if (envKey) return envKey;

  const dir = customKeyDir ?? configuredKeyDir;
  if (!dir) throw new Error('Vault key directory is not configured');
  const keyPath = path.join(dir, '.vault.key');

  const existing = readExistingKeyFile(keyPath);
  if (existing) return existing;

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // Directory may already exist
  }

  const newKey = crypto.randomBytes(32);
  try {
    fs.writeFileSync(keyPath, newKey.toString('hex'), { mode: 0o600, flag: 'wx' });
    return newKey;
  } catch (err: unknown) {
    if (isNodeErrorWithCode(err, 'EEXIST')) {
      return readExistingKeyFile(keyPath) ?? newKey;
    }
  }
  return newKey;
}
