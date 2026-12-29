import { afterEach, describe, expect, it } from 'vitest';

import { ApiError } from '@aegis/api-client';

import { restoreEnglish, switchToUkrainianTestBundle } from './__fixtures__/uk-test-bundle';
import { resolveApiErrorMessage, resolveNotificationMessage } from './index';

// R-STR-2 (docs-internal/product/translations.md): counts use plural-aware keys, so toasts read
// "1 mod" and "2 mods" instead of "mod(s)". Params are the ones the callers pass today.

afterEach(async () => {
  await restoreEnglish();
});

function description(...args: Parameters<typeof resolveNotificationMessage>): string {
  return resolveNotificationMessage(...args).description;
}

describe('plural-aware notification texts in en-US', () => {
  it.each([
    [1, 'Exported 1 mod to preset.json.'],
    [3, 'Exported 3 mods to preset.json.'],
  ])('says the exported mod count for %i', (count, expected) => {
    expect(description('MOD_PRESET_EXPORTED', { count, filename: 'preset.json' })).toBe(expected);
  });

  it.each([
    [0, 'Checked Steam Workshop metadata. 0 updates available.'],
    [1, 'Checked Steam Workshop metadata. 1 update available.'],
    [2, 'Checked Steam Workshop metadata. 2 updates available.'],
  ])('says the available update count for %i', (count, expected) => {
    expect(description('MOD_UPDATES_CHECKED', { count })).toBe(expected);
  });

  it.each([
    [1, 'Terminated 1 other session.'],
    [3, 'Terminated 3 other sessions.'],
  ])('says the terminated session count for %i', (count, expected) => {
    expect(description('OTHER_SESSIONS_REVOKED', { count })).toBe(expected);
  });

  it.each([
    [1, 2, 'Added 1 mod to the server (2 skipped).'],
    [2, 0, 'Added 2 mods to the server (0 skipped).'],
  ])('says the added mod count for %i added', (addedCount, skippedCount, expected) => {
    expect(description('MODS_BATCH_ADDED', { addedCount, skippedCount })).toBe(expected);
  });

  it.each([
    [1, 2, 0, 'Replaced the Workshop mods: 1 mod added, 2 mods kept, 0 mods removed.'],
    [2, 1, 1, 'Replaced the Workshop mods: 2 mods added, 1 mod kept, 1 mod removed.'],
  ])(
    'pluralises each count of a replaced preset (%i added, %i kept, %i removed)',
    (addedCount, keptCount, removedCount, expected) => {
      expect(description('MODS_PRESET_REPLACED', { addedCount, keptCount, removedCount })).toBe(
        expected,
      );
    },
  );
});

describe('plural-aware error texts in en-US', () => {
  function validationFailed(errorCount: number): ApiError {
    return new ApiError('Validation error', 422, {
      errorCode: 'CONFIG_VALIDATION_FAILED',
      message: 'Validation error',
      params: { errorCount, firstLine: 4, firstMessage: 'Bad value' },
    });
  }

  it('says "1 error blocks saving" for one error', () => {
    expect(resolveApiErrorMessage(validationFailed(1)).description).toBe(
      '1 error blocks saving. Line 4: Bad value',
    );
  });

  it('says "3 errors block saving" for three errors', () => {
    expect(resolveApiErrorMessage(validationFailed(3)).description).toBe(
      '3 errors block saving. Line 4: Bad value',
    );
  });
});

describe('plural-aware notification texts in uk-UA', () => {
  it.each([
    [1, 'one:1'],
    [3, 'few:3'],
    [5, 'many:5'],
  ])('picks the Ukrainian form of the terminated session count %i', async (count, expected) => {
    await switchToUkrainianTestBundle({
      notifications: {
        OTHER_SESSIONS_REVOKED: {
          description_one: 'one:{{count}}',
          description_few: 'few:{{count}}',
          description_many: 'many:{{count}}',
          description_other: 'other:{{count}}',
        },
      },
    });

    expect(description('OTHER_SESSIONS_REVOKED', { count })).toBe(expected);
  });
});
