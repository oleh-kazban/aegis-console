import nodeCrypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { legacyHashPassword } from './__fixtures__/legacy-hash';
import {
  decryptVaultSecret,
  deriveVaultKey,
  encryptVaultSecret,
  hashPassword,
  needsRehash,
  PASSWORD_HASH_COST,
  resolveVaultKey,
  UNUSABLE_PASSWORD_HASH,
  verifyPassword,
  verifyPasswordEqualWork,
  verifyVaultKey,
} from './crypto';

describe('Password Hashing & Verification (scrypt)', () => {
  it('generates salted hash that verifies against original password', () => {
    const rawPassword = 'SuperSecretPassword123!';
    const hash = hashPassword(rawPassword);

    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    expect(verifyPassword(rawPassword, hash)).toBe(true);
  });

  it('writes the cost from the one exported constant', () => {
    const { N, r, p } = PASSWORD_HASH_COST;

    expect(hashPassword('x').startsWith(`scrypt$${N}$${r}$${p}$`)).toBe(true);
  });

  it('verifies a legacy salt:key hash', () => {
    const legacy = legacyHashPassword('legacy-pass');

    expect(verifyPassword('legacy-pass', legacy)).toBe(true);
    expect(verifyPassword('other-pass', legacy)).toBe(false);
  });

  it('rejects a wrong password for a v1 hash made with the same salt shape', () => {
    expect(verifyPassword('a', hashPassword('b'))).toBe(false);
  });

  it.each([
    ['wrong field count', `scrypt$16384$8$1$${'a'.repeat(32)}`],
    ['too many fields', `scrypt$16384$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}$x`],
    ['unknown tag', `bcrypt$16384$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['N not a power of two', `scrypt$16383$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['N above the bound', `scrypt$4294967296$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['N above the bound, short fields', 'scrypt$4294967296$8$1$aa$bb'],
    ['N below the bound', `scrypt$512$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['r above the bound', `scrypt$16384$33$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['p above the bound', `scrypt$16384$8$17$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['non-numeric N', `scrypt$abc$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['non-hex salt', `scrypt$16384$8$1$${'z'.repeat(32)}$${'b'.repeat(128)}`],
    ['non-hex key', `scrypt$16384$8$1$${'a'.repeat(32)}$${'z'.repeat(128)}`],
    ['empty key', `scrypt$16384$8$1$${'a'.repeat(32)}$`],
  ])('returns false without throwing for a malformed hash: %s', (_label, stored) => {
    expect(() => verifyPassword('password', stored)).not.toThrow();
    expect(verifyPassword('password', stored)).toBe(false);
  });

  it('returns false when scrypt throws a RangeError', () => {
    const hash = hashPassword('p');
    vi.spyOn(nodeCrypto, 'scryptSync').mockImplementationOnce(() => {
      throw new RangeError('memory limit exceeded');
    });

    expect(verifyPassword('p', hash)).toBe(false);
    vi.restoreAllMocks();
  });
});

describe('needsRehash', () => {
  it('is true for a legacy hash', () => {
    expect(needsRehash(legacyHashPassword('x'))).toBe(true);
  });

  it('is false for a hash written now', () => {
    expect(needsRehash(hashPassword('x'))).toBe(false);
  });

  it.each([
    ['N', `scrypt$8192$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['r', `scrypt$16384$4$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['p', `scrypt$16384$8$2$${'a'.repeat(32)}$${'b'.repeat(128)}`],
  ])('is true for a v1 hash with an outdated %s', (_label, stored) => {
    expect(needsRehash(stored)).toBe(true);
  });

  it.each(['!', '', 'malformed', 'scrypt$4294967296$8$1$aa$bb'])(
    'is false for the unusable or malformed hash %j',
    stored => {
      expect(needsRehash(stored)).toBe(false);
    },
  );
});

describe('Password hash format details', () => {
  it('verifies a v1 hash with a non-default cost by its stored cost', () => {
    const salt = 'a'.repeat(32);
    const key = nodeCrypto.scryptSync('p', salt, 64, { N: 1024, r: 8, p: 1 }).toString('hex');

    expect(verifyPassword('p', `scrypt$1024$8$1$${salt}$${key}`)).toBe(true);
  });

  it('rejects incorrect passwords', () => {
    const hash = hashPassword('correctPassword');
    expect(verifyPassword('wrongPassword', hash)).toBe(false);
  });

  it('generates unique salts and hashes for the same password', () => {
    const hash1 = hashPassword('identicalPassword');
    const hash2 = hashPassword('identicalPassword');

    expect(hash1).not.toBe(hash2);
    expect(verifyPassword('identicalPassword', hash1)).toBe(true);
    expect(verifyPassword('identicalPassword', hash2)).toBe(true);
  });

  it('safely rejects malformed stored hashes without throwing', () => {
    expect(verifyPassword('password', 'malformed')).toBe(false);
    expect(verifyPassword('password', '')).toBe(false);
    expect(verifyPassword('password', 'invalid:salt:length')).toBe(false);
  });

  it.each(['', '!', 'admin', UNUSABLE_PASSWORD_HASH, 'a:b'])(
    'never verifies %j against the unusable hash',
    password => {
      expect(verifyPassword(password, UNUSABLE_PASSWORD_HASH)).toBe(false);
    },
  );

  it('uses a stored value without the salt:key shape as the unusable hash', () => {
    expect(UNUSABLE_PASSWORD_HASH).not.toContain(':');
    expect(UNUSABLE_PASSWORD_HASH.length).toBeGreaterThan(0);
  });
});

describe('AES-256-GCM Vault Cryptography (ARCH-01, GUARD-03)', () => {
  const masterSecret = 'dsm-secure-master-installation-secret-2026';
  const derivedKey = deriveVaultKey(masterSecret);

  it('derives a deterministic 32-byte (256-bit) vault key from master secret', () => {
    const key1 = deriveVaultKey(masterSecret);
    const key2 = deriveVaultKey(masterSecret);

    expect(key1).toHaveLength(32);
    expect(key1.equals(key2)).toBe(true);

    const differentKey = deriveVaultKey('another-secret');
    expect(key1.equals(differentKey)).toBe(false);
  });

  it('encrypts plaintext to iv:authTag:ciphertext envelope and successfully decrypts it', () => {
    const plaintext = 'SteamUserSecretP@ssw0rd!#2026';
    const envelope = encryptVaultSecret(plaintext, derivedKey);

    expect(envelope).not.toBe(plaintext);
    expect(envelope).not.toContain(plaintext);

    const parts = envelope.split(':');
    expect(parts).toHaveLength(3);
    const [ivHex, authTagHex, cipherHex] = parts;

    // IV: 12 bytes = 24 hex chars
    expect(ivHex).toHaveLength(24);
    // GCM Tag: 16 bytes = 32 hex chars
    expect(authTagHex).toHaveLength(32);
    expect(cipherHex.length).toBeGreaterThan(0);

    const decrypted = decryptVaultSecret(envelope, derivedKey);
    expect(decrypted).toBe(plaintext);
  });

  it('generates unique IVs and distinct ciphertexts for identical plaintext', () => {
    const plaintext = 'ConsistentPassword123';
    const env1 = encryptVaultSecret(plaintext, derivedKey);
    const env2 = encryptVaultSecret(plaintext, derivedKey);

    expect(env1).not.toBe(env2);
    expect(env1.split(':')[0]).not.toBe(env2.split(':')[0]); // distinct IVs

    expect(decryptVaultSecret(env1, derivedKey)).toBe(plaintext);
    expect(decryptVaultSecret(env2, derivedKey)).toBe(plaintext);
  });

  it('supports 64-character hex strings and raw Buffer keys', () => {
    const hexKey = derivedKey.toString('hex');
    const plaintext = 'TokenValueForSteamAuth';

    const envelopeFromHex = encryptVaultSecret(plaintext, hexKey);
    expect(decryptVaultSecret(envelopeFromHex, derivedKey)).toBe(plaintext);

    const envelopeFromBuf = encryptVaultSecret(plaintext, derivedKey);
    expect(decryptVaultSecret(envelopeFromBuf, hexKey)).toBe(plaintext);
  });

  it('rejects tampered ciphertext with authentication error (GUARD-03 tamper resistance)', () => {
    const plaintext = 'CriticalSteamMasterPassword';
    const envelope = encryptVaultSecret(plaintext, derivedKey);
    const [iv, tag, ciphertext] = envelope.split(':');

    // Flip the first character of the ciphertext
    const tamperedChar = ciphertext[0] === 'a' ? 'b' : 'a';
    const tamperedCiphertext = `${tamperedChar}${ciphertext.slice(1)}`;
    const tamperedEnvelope = `${iv}:${tag}:${tamperedCiphertext}`;

    expect(() => decryptVaultSecret(tamperedEnvelope, derivedKey)).toThrow();
  });

  it('rejects tampered auth tag with authentication error (GUARD-03)', () => {
    const plaintext = 'CriticalSteamMasterPassword';
    const envelope = encryptVaultSecret(plaintext, derivedKey);
    const [iv, tag, ciphertext] = envelope.split(':');

    // Flip the first character of the auth tag
    const tamperedTagChar = tag[0] === '0' ? '1' : '0';
    const tamperedTag = `${tamperedTagChar}${tag.slice(1)}`;
    const tamperedEnvelope = `${iv}:${tamperedTag}:${ciphertext}`;

    expect(() => decryptVaultSecret(tamperedEnvelope, derivedKey)).toThrow();
  });

  it('rejects decryption when wrong secret key is provided', () => {
    const plaintext = 'SecretPayload';
    const envelope = encryptVaultSecret(plaintext, derivedKey);
    const wrongKey = deriveVaultKey('completely-different-password');

    expect(() => decryptVaultSecret(envelope, wrongKey)).toThrow();
  });

  it('rejects malformed envelope format without throwing unhandled exceptions', () => {
    expect(() => decryptVaultSecret('only-one-part', derivedKey)).toThrow(
      'Invalid vault secret envelope format',
    );
    expect(() => decryptVaultSecret('iv:tag', derivedKey)).toThrow(
      'Invalid vault secret envelope format',
    );
  });

  it('verifyVaultKey validates 256-bit key vectors correctly', () => {
    expect(verifyVaultKey(derivedKey)).toBe(true);
    expect(verifyVaultKey(derivedKey.toString('hex'))).toBe(true);
    expect(verifyVaultKey(masterSecret)).toBe(true); // scrypt derives 32 bytes

    // Invalid key types
    expect(verifyVaultKey(null as unknown as string)).toBe(false);
    expect(verifyVaultKey({} as unknown as string)).toBe(false);
  });
});

describe('resolveVaultKey (File & Env Fallback)', () => {
  const originalSteamEnv = process.env.STEAM_VAULT_KEY;
  const originalDsmEnv = process.env.DSM_VAULT_KEY;
  const testDir = path.resolve(process.cwd(), 'tmp/test-vault-keys');

  beforeEach(() => {
    delete process.env.STEAM_VAULT_KEY;
    delete process.env.DSM_VAULT_KEY;
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    if (originalSteamEnv !== undefined) {
      process.env.STEAM_VAULT_KEY = originalSteamEnv;
    } else {
      delete process.env.STEAM_VAULT_KEY;
    }
    if (originalDsmEnv !== undefined) {
      process.env.DSM_VAULT_KEY = originalDsmEnv;
    } else {
      delete process.env.DSM_VAULT_KEY;
    }
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  it('prioritizes STEAM_VAULT_KEY environment variable when present', () => {
    process.env.STEAM_VAULT_KEY = 'custom-env-steam-vault-key-123';
    const key = resolveVaultKey(testDir);

    expect(key).toHaveLength(32);
    expect(key.equals(deriveVaultKey('custom-env-steam-vault-key-123'))).toBe(true);
    expect(fs.existsSync(path.join(testDir, '.vault.key'))).toBe(false);
  });

  it('falls back to DSM_VAULT_KEY if STEAM_VAULT_KEY is empty', () => {
    process.env.DSM_VAULT_KEY = 'dsm-vault-key-fallback-456';
    const key = resolveVaultKey(testDir);

    expect(key).toHaveLength(32);
    expect(key.equals(deriveVaultKey('dsm-vault-key-fallback-456'))).toBe(true);
  });

  it('creates and persists a .vault.key file when no environment variables are present', () => {
    const key1 = resolveVaultKey(testDir);
    expect(key1).toHaveLength(32);

    const keyFilePath = path.join(testDir, '.vault.key');
    expect(fs.existsSync(keyFilePath)).toBe(true);

    // Reading again loads the same key from file
    const key2 = resolveVaultKey(testDir);
    expect(key2.equals(key1)).toBe(true);
  });

  it('writes key file with mode 0o600 and flag wx to prevent race condition clobbering (GUARD-03)', () => {
    const writeSpy = vi.spyOn(fs, 'writeFileSync');
    const key = resolveVaultKey(testDir);
    expect(key).toHaveLength(32);

    const keyFilePath = path.join(testDir, '.vault.key');
    expect(writeSpy).toHaveBeenCalledWith(keyFilePath, key.toString('hex'), {
      mode: 0o600,
      flag: 'wx',
    });
  });

  it('recovers and reads existing key file when EEXIST is encountered during concurrent creation (GUARD-03)', () => {
    const existingKeyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    let writeAttempts = 0;
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {
      writeAttempts++;
      const err = new Error('file already exists');
      (err as unknown as { code: string }).code = 'EEXIST';
      throw err;
    });

    let readCount = 0;
    vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
      readCount++;
      if (readCount === 1) {
        const err = new Error('no such file or directory');
        (err as unknown as { code: string }).code = 'ENOENT';
        throw err;
      }
      return existingKeyHex;
    });

    const key = resolveVaultKey(testDir);
    expect(writeAttempts).toBe(1);
    expect(readCount).toBe(2);
    expect(key).toEqual(Buffer.from(existingKeyHex, 'hex'));
  });

  it('returns generated in-memory key if EEXIST occurs but key file cannot be read (GUARD-03)', () => {
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {
      const err = new Error('file already exists');
      (err as unknown as { code: string }).code = 'EEXIST';
      throw err;
    });

    const key = resolveVaultKey(testDir);
    expect(key).toHaveLength(32);
  });
});

describe('verifyPasswordEqualWork (equal password work, AC-1)', () => {
  beforeAll(() => {
    // The dummy hash is derived on first use; counting starts after that.
    verifyPasswordEqualWork('warm-up', undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const scryptCalls = () => vi.spyOn(nodeCrypto, 'scryptSync');

  it.each([
    ['undefined (unknown login)', undefined],
    ['the unusable hash', UNUSABLE_PASSWORD_HASH],
    ['an empty string', ''],
    ['a missing key part', 'abc:'],
    ['a missing salt part', ':abc'],
    ['no separator', 'malformed'],
  ])('runs one scrypt and returns false for %s', (_label, stored) => {
    const spy = scryptCalls();

    expect(verifyPasswordEqualWork('some-password', stored)).toBe(false);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('runs one scrypt with the 64 byte key length of real hashes for an unknown login', () => {
    const spy = scryptCalls();

    verifyPasswordEqualWork('some-password', undefined);

    expect(spy).toHaveBeenCalledWith(
      'some-password',
      expect.any(String),
      64,
      expect.objectContaining({ N: 16384, r: 8, p: 1 }),
    );
  });

  it.each([
    ['wrong field count', `scrypt$16384$8$1$${'a'.repeat(32)}`],
    ['N not a power of two', `scrypt$16383$8$1$${'a'.repeat(32)}$${'b'.repeat(128)}`],
    ['N above the bound', 'scrypt$4294967296$8$1$aa$bb'],
    ['non-hex fields', `scrypt$16384$8$1$${'z'.repeat(32)}$${'z'.repeat(128)}`],
  ])('runs one scrypt and returns false for a malformed v1 hash: %s', (_label, stored) => {
    const spy = scryptCalls();

    expect(verifyPasswordEqualWork('some-password', stored)).toBe(false);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  describe('stored cost above the current cost', () => {
    const fields = `$${'a'.repeat(32)}$${'b'.repeat(128)}`;

    it.each([
      ['N above 32768', `scrypt$65536$8$1${fields}`],
      ['r above 8', `scrypt$16384$9$1${fields}`],
      ['p above 2', `scrypt$16384$8$3${fields}`],
    ])('runs one scrypt and returns false for %s', (_label, stored) => {
      const spy = scryptCalls();

      expect(verifyPasswordEqualWork('some-password', stored)).toBe(false);

      expect(spy).toHaveBeenCalledTimes(1);
      // The one call is the dummy at the current cost, not the stored cost.
      expect(spy).toHaveBeenCalledWith(
        'some-password',
        expect.any(String),
        64,
        expect.objectContaining({ N: 16384, r: 8, p: 1 }),
      );
    });

    it.each([
      ['the current cost', PASSWORD_HASH_COST],
      ['N=1024', { N: 1024, r: 8, p: 1 }],
    ])('still verifies a v1 hash with %s', (_label, cost) => {
      const salt = '01'.repeat(16);
      const key = nodeCrypto.scryptSync('pw', salt, 64, { ...cost, maxmem: 64 * 1024 * 1024 });
      const stored = `scrypt$${cost.N}$${cost.r}$${cost.p}$${salt}$${key.toString('hex')}`;

      expect(verifyPasswordEqualWork('pw', stored)).toBe(true);
    });
  });

  it('verifies a legacy hash with one scrypt', () => {
    const legacy = legacyHashPassword('correct');
    const spy = scryptCalls();

    expect(verifyPasswordEqualWork('correct', legacy)).toBe(true);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('runs one scrypt for a wrong password against a legacy hash', () => {
    const legacy = legacyHashPassword('correct');
    const spy = scryptCalls();

    expect(verifyPasswordEqualWork('wrong', legacy)).toBe(false);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('runs one scrypt for a wrong password against a real hash', () => {
    const hash = hashPassword('correct');
    const spy = scryptCalls();

    expect(verifyPasswordEqualWork('wrong', hash)).toBe(false);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('verifies a correct password against a real hash with one scrypt', () => {
    const hash = hashPassword('correct');
    const spy = scryptCalls();

    expect(verifyPasswordEqualWork('correct', hash)).toBe(true);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each(['', '!', 'password', 'Test-Pass-123!', UNUSABLE_PASSWORD_HASH])(
    'never accepts %j for an unknown login',
    password => {
      expect(verifyPasswordEqualWork(password, undefined)).toBe(false);
    },
  );

  it('derives the dummy hash once and reuses it afterwards', async () => {
    vi.resetModules();
    const fresh = await import('./crypto');
    const spy = scryptCalls();

    fresh.warmPasswordWork();
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    spy.mockClear();

    fresh.warmPasswordWork();
    expect(spy).not.toHaveBeenCalled();

    expect(fresh.verifyPasswordEqualWork('x', undefined)).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('verifyPassword stays unchanged for the unusable hash', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns false without any scrypt call', () => {
    const spy = vi.spyOn(nodeCrypto, 'scryptSync');

    expect(verifyPassword('x', UNUSABLE_PASSWORD_HASH)).toBe(false);

    expect(spy).not.toHaveBeenCalled();
  });
});
