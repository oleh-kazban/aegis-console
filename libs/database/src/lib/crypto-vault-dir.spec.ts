import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureVaultKeyDir, deriveVaultKey, resolveVaultKey } from './crypto';

// Module state: the unconfigured cases must run before any configureVaultKeyDir call.
describe('vault key directory', () => {
  let dir: string;

  beforeEach(() => {
    vi.stubEnv('STEAM_VAULT_KEY', '');
    vi.stubEnv('DSM_VAULT_KEY', '');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-vault-dir-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('throws when no directory is configured and no key is in the environment', () => {
    expect(() => resolveVaultKey()).toThrow('Vault key directory is not configured');
  });

  it('never reads the working directory when unconfigured', () => {
    const cwdSpy = vi.spyOn(process, 'cwd');

    expect(() => resolveVaultKey()).toThrow();
    expect(cwdSpy).not.toHaveBeenCalled();
  });

  it('still prefers an environment key when no directory is configured', () => {
    vi.stubEnv('DSM_VAULT_KEY', 'env-key-without-directory-123');

    expect(resolveVaultKey().equals(deriveVaultKey('env-key-without-directory-123'))).toBe(true);
  });

  it('uses the configured directory for .vault.key', () => {
    configureVaultKeyDir(dir);

    const key = resolveVaultKey();

    expect(fs.readFileSync(path.join(dir, '.vault.key'), 'utf8')).toBe(key.toString('hex'));
  });

  it('returns the same key on every call with the configured directory', () => {
    configureVaultKeyDir(dir);

    expect(resolveVaultKey().equals(resolveVaultKey())).toBe(true);
  });

  it('lets an explicit directory win over the configured one', () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-vault-other-'));
    try {
      configureVaultKeyDir(dir);

      resolveVaultKey(other);

      expect(fs.existsSync(path.join(other, '.vault.key'))).toBe(true);
      expect(fs.existsSync(path.join(dir, '.vault.key'))).toBe(false);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it('lets an environment key win over the configured directory', () => {
    configureVaultKeyDir(dir);
    vi.stubEnv('STEAM_VAULT_KEY', 'env-wins-over-directory-1');

    resolveVaultKey();

    expect(fs.existsSync(path.join(dir, '.vault.key'))).toBe(false);
  });

  it('never reads the working directory once configured', () => {
    configureVaultKeyDir(dir);
    const cwdSpy = vi.spyOn(process, 'cwd');

    resolveVaultKey();

    expect(cwdSpy).not.toHaveBeenCalled();
  });
});
