import { afterEach, describe, expect, it, vi } from 'vitest';

import { nativeModuleLoadMessage } from './native-module';

describe('nativeModuleLoadMessage', () => {
  const expectedMessage = (version: string): string =>
    `Aegis cannot load the SQLite native module (better-sqlite3) on Node ${version}. Run "pnpm rebuild better-sqlite3" and start again.`;

  it('names the Node version, the module and the rebuild command for ERR_DLOPEN_FAILED', () => {
    const error = Object.assign(new Error('dlopen failed'), { code: 'ERR_DLOPEN_FAILED' });

    expect(nativeModuleLoadMessage(error, 'v26.1.0')).toBe(expectedMessage('v26.1.0'));
  });

  it('recognises a NODE_MODULE_VERSION mismatch text', () => {
    const error = new Error(
      'The module was compiled against a different Node.js version using NODE_MODULE_VERSION 137.',
    );

    expect(nativeModuleLoadMessage(error, 'v26.0.0')).toBe(expectedMessage('v26.0.0'));
  });

  it('recognises a message that names better_sqlite3.node', () => {
    expect(nativeModuleLoadMessage(new Error('cannot open better_sqlite3.node'), 'v26.0.0')).toBe(
      expectedMessage('v26.0.0'),
    );
  });

  it('recognises the missing bindings file text', () => {
    expect(
      nativeModuleLoadMessage(
        new Error('Could not locate the bindings file. Tried: ...'),
        'v26.0.0',
      ),
    ).toBe(expectedMessage('v26.0.0'));
  });

  it('uses the running Node version by default', () => {
    const error = Object.assign(new Error('x'), { code: 'ERR_DLOPEN_FAILED' });

    expect(nativeModuleLoadMessage(error)).toBe(expectedMessage(process.version));
  });

  it('returns null for an unrelated error', () => {
    expect(nativeModuleLoadMessage(new Error('EACCES: permission denied'))).toBeNull();
  });

  it.each([undefined, null, 'string failure', 42])('returns null for the non-error %j', value => {
    expect(nativeModuleLoadMessage(value)).toBeNull();
  });

  describe('in a package (AC-5)', () => {
    const error = Object.assign(new Error('invalid ELF header'), { code: 'ERR_DLOPEN_FAILED' });
    const packagedMessage =
      'Aegis cannot load the SQLite native module (better-sqlite3) on Node v26.0.0: invalid ELF header. The package is incomplete or does not fit this system. Unpack or build the package again.';

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('gives the reason and advises no tool the package lacks', () => {
      const message = nativeModuleLoadMessage(error, 'v26.0.0', true);

      expect(message).toBe(packagedMessage);
      expect(message).not.toContain('pnpm');
    });

    it('knows a package by AEGIS_PACKAGE=1', () => {
      vi.stubEnv('AEGIS_PACKAGE', '1');

      expect(nativeModuleLoadMessage(error, 'v26.0.0')).toBe(packagedMessage);
    });

    it.each([undefined, '', '0'])('keeps the source advice for AEGIS_PACKAGE=%j', value => {
      vi.stubEnv('AEGIS_PACKAGE', value);

      expect(nativeModuleLoadMessage(error, 'v26.0.0')).toBe(expectedMessage('v26.0.0'));
    });

    it('returns null for an unrelated error', () => {
      expect(nativeModuleLoadMessage(new Error('EADDRINUSE'), 'v26.0.0', true)).toBeNull();
    });
  });
});
