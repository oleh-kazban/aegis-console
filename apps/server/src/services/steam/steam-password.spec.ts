import { describe, expect, it, vi } from 'vitest';

import type { SteamSettings } from '@aegis/database';

import { passwordGetter } from './steam-password';

const decrypt = vi.fn();
vi.mock('@aegis/database', () => ({
  decryptVaultSecret: (...a: unknown[]) => decrypt(...a),
}));

const KEY = Buffer.alloc(32, 1);
const withPw = { steamPasswordEncrypted: 'enc' } as SteamSettings;

describe('passwordGetter', () => {
  it('returns the decrypted password', () => {
    decrypt.mockReturnValue('s3cret');
    expect(passwordGetter(withPw, KEY)()).toBe('s3cret');
    expect(decrypt).toHaveBeenCalledWith('enc', KEY);
  });

  it('returns null without a stored password or a vault key', () => {
    expect(passwordGetter({ steamPasswordEncrypted: null } as SteamSettings, KEY)()).toBeNull();
    expect(passwordGetter(withPw, undefined)()).toBeNull();
  });

  it('returns null when the password contains a line break', () => {
    decrypt.mockReturnValue('a\nb');
    expect(passwordGetter(withPw, KEY)()).toBeNull();
    decrypt.mockReturnValue('a\rb');
    expect(passwordGetter(withPw, KEY)()).toBeNull();
  });

  it('returns null when decryption throws', () => {
    decrypt.mockImplementation(() => {
      throw new Error('key material');
    });
    expect(passwordGetter(withPw, KEY)()).toBeNull();
  });
});
