import { decryptVaultSecret, type SteamSettings } from '@aegis/database';

export function passwordGetter(settings: SteamSettings, vaultKey?: Buffer): () => string | null {
  return () => {
    if (!settings.steamPasswordEncrypted || !vaultKey) {
      return null;
    }
    try {
      const password = decryptVaultSecret(settings.steamPasswordEncrypted, vaultKey);
      // A line break would put the rest of the password on standard input as a second line.
      return /[\r\n]/.test(password) ? null : password;
    } catch {
      // No password is passed on; the vault error text is not logged because it can contain key material.
      return null;
    }
  };
}
