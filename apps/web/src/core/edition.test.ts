import { afterEach, describe, expect, it, vi } from 'vitest';

// The name is read when the module loads, so each case loads it again.
async function load(name: string | undefined) {
  vi.stubEnv('VITE_AEGIS_EDITION', name);
  vi.resetModules();
  return {
    ...(await import('./edition')),
    ...(await import('./navigation/document-title')),
  };
}

describe('edition name', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([undefined, ''])('is CE when the build gives %j', async name => {
    const { EDITION, PRODUCT_NAME, buildDocumentTitle } = await load(name);

    expect(EDITION).toBe('CE');
    expect(PRODUCT_NAME).toBe('Aegis CE');
    expect(buildDocumentTitle({ page: 'Mods' })).toBe('Mods · Aegis CE');
  });

  it('is the name the build gives, as written, in the product name and tab titles', async () => {
    const { EDITION, PRODUCT_NAME, buildDocumentTitle } = await load('Lab');

    expect(EDITION).toBe('Lab');
    expect(PRODUCT_NAME).toBe('Aegis Lab');
    expect(buildDocumentTitle({ page: 'Mods', serverName: 'Chernarus' })).toBe(
      'Mods · Chernarus · Aegis Lab',
    );
    expect(buildDocumentTitle({})).toBe('Aegis Lab');
  });
});
