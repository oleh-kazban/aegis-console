import { describe, expect, it } from 'vitest';

import * as profileContract from './profile.contract';

// R-LNG-1 (docs-internal/product/translations.md): the profile exposes and accepts `locale`.
// Read through the namespace so a missing export fails at run time, not at import.
const { updateProfileSchema, userProfileSchema } = profileContract;
const contract = profileContract as Record<string, unknown>;

const PROFILE = {
  id: 'usr-1',
  username: 'operator',
  role: 'admin',
  createdAt: '2026-11-01T12:00:00.000Z',
};

describe('SUPPORTED_LOCALES and localeSchema (R-LNG-1)', () => {
  it('lists English and Ukrainian, in that order', () => {
    expect(contract['SUPPORTED_LOCALES']).toEqual(['en-US', 'uk-UA']);
  });

  it.each(['en-US', 'uk-UA'])('accepts %s', locale => {
    const schema = profileContract.localeSchema;

    expect(schema.safeParse(locale).success).toBe(true);
  });

  it.each(['de-DE', 'uk', 'en', 'uk-ua', '', null])('rejects %j', value => {
    const schema = profileContract.localeSchema;

    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe('userProfileSchema.locale (R-LNG-1)', () => {
  it.each(['en-US', 'uk-UA'] as const)('keeps a %s locale', locale => {
    const result = userProfileSchema.parse({ ...PROFILE, locale });

    expect(result).toMatchObject({ locale });
  });

  it('keeps a null locale', () => {
    const result = userProfileSchema.parse({ ...PROFILE, locale: null });

    expect(result).toHaveProperty('locale', null);
  });

  it('stays valid when locale is omitted (older server)', () => {
    expect(userProfileSchema.safeParse(PROFILE).success).toBe(true);
  });

  it('rejects an unsupported locale', () => {
    expect(userProfileSchema.safeParse({ ...PROFILE, locale: 'de-DE' }).success).toBe(false);
  });
});

describe('updateProfileSchema.locale (R-LNG-1)', () => {
  it.each(['en-US', 'uk-UA'] as const)('accepts and keeps %s', locale => {
    const result = updateProfileSchema.parse({ locale });

    expect(result).toEqual({ locale });
  });

  it('accepts null to clear the language', () => {
    expect(updateProfileSchema.parse({ locale: null })).toEqual({ locale: null });
  });

  it('stays valid when locale is omitted (older client)', () => {
    expect(updateProfileSchema.parse({ timeFormat: '12h' })).toEqual({ timeFormat: '12h' });
  });

  it.each(['de-DE', 'uk', ''])('rejects %j', locale => {
    const result = updateProfileSchema.safeParse({ locale });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['locale']);
  });
});
