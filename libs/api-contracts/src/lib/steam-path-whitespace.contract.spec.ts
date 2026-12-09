import { describe, expect, it } from 'vitest';

import { safePathSchema } from './server.contract';
import { updateSteamSettingsSchema } from './steam.contract';

const FIELDS = ['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const;
const PADDINGS = [
  ['a trailing space', '', ' '],
  ['a leading space', ' ', ''],
  ['a non-breaking space', '\u00a0', '\u00a0'],
  ['an em space', '\u2003', '\u2003'],
] as const;
const PATH = '/opt/dayz-x/steamcmd';

describe('updateSteamSettingsSchema path whitespace (AC-1)', () => {
  describe.each(FIELDS)('%s', field => {
    it.each(PADDINGS)('trims %s around the path', (_name, before, after) => {
      const parsed = updateSteamSettingsSchema.parse({ [field]: `${before}${PATH}${after}` });

      expect(parsed[field]).toBe(PATH);
    });

    it.each(['   ', '\u00a0', '\u2003 '])('rejects the whitespace-only value %j', value => {
      const result = updateSteamSettingsSchema.safeParse({ [field]: value });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual([field]);
    });

    it('keeps null as null', () => {
      expect(updateSteamSettingsSchema.parse({ [field]: null })[field]).toBeNull();
    });
  });
});

describe('safePathSchema (AC-4)', () => {
  it('does not trim, so server install, profile and mission paths keep their contract', () => {
    const result = safePathSchema.safeParse(`${PATH} `);

    expect(result.success).toBe(true);
    expect(result.data).toBe(`${PATH} `);
  });
});
