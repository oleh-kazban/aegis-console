import nodeCrypto from 'node:crypto';

/** The pre-versioned password hash (`salt:key`, scrypt defaults). Test-only. */
export function legacyHashPassword(password: string): string {
  const salt = nodeCrypto.randomBytes(16).toString('hex');
  return `${salt}:${nodeCrypto.scryptSync(password, salt, 64).toString('hex')}`;
}
