import { describe, expect, it } from 'vitest';

import { buildDocumentTitle } from './document-title';

describe('buildDocumentTitle', () => {
  it('joins page, server name and product name with " · "', () => {
    expect(buildDocumentTitle({ page: 'Mods', serverName: 'Chernarus' })).toBe(
      'Mods · Chernarus · Aegis',
    );
  });

  it('omits the server name when there is none', () => {
    expect(buildDocumentTitle({ page: 'Mods' })).toBe('Mods · Aegis');
  });

  it.each([undefined, ''])('treats a server name of %j as missing', serverName => {
    expect(buildDocumentTitle({ page: 'Mods', serverName })).toBe('Mods · Aegis');
  });

  it('returns the product name alone when there is no page', () => {
    expect(buildDocumentTitle({})).toBe('Aegis');
  });

  it('returns the product name alone for an empty page', () => {
    expect(buildDocumentTitle({ page: '' })).toBe('Aegis');
  });

  it('drops the server name when there is no page', () => {
    expect(buildDocumentTitle({ serverName: 'Chernarus' })).toBe('Aegis');
  });
});
