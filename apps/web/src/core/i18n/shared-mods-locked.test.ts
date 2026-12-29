import { afterAll, describe, expect, it } from 'vitest';

import { i18n, resolveApiErrorMessage } from './i18n';

describe('SERVER_SHARED_MODS_LOCKED message', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en-US');
  });

  it.each([
    ['en-US', /mods are shared/i],
    ['uk-UA', /Моди спільні/],
  ])('names the other server and says the mods are shared (%s)', async (language, shared) => {
    await i18n.changeLanguage(language);

    const { description } = resolveApiErrorMessage({
      errorCode: 'SERVER_SHARED_MODS_LOCKED',
      params: { name: 'Production' },
      apiMessage: 'Server text',
    });

    expect(description).toContain('Production');
    expect(description).toMatch(shared);
  });
});
