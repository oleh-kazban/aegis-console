import { afterEach, describe, expect, it, vi } from 'vitest';

import { childProcessEnv } from './child-env';

describe('childProcessEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['STEAM_VAULT_KEY', 'dsm_vault_key', 'SESSION_SECRET', 'DSM_ADMIN_PASSWORD'])(
    'leaves %s out and keeps the rest',
    name => {
      vi.stubEnv(name, 'secret');
      vi.stubEnv('AEGIS_TEST_PLAIN', 'kept');

      const env = childProcessEnv();

      expect(env).not.toHaveProperty(name);
      expect(env.AEGIS_TEST_PLAIN).toBe('kept');
      expect(process.env[name]).toBe('secret');
    },
  );
});
