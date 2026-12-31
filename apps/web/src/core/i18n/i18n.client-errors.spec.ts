import { afterEach, describe, expect, it } from 'vitest';

import { ApiError, ValidationError } from '@aegis/api-client';
import { CONFIG_PATH_INVALID_REASONS } from '@aegis/api-contracts';

import { restoreEnglish, switchToUkrainianTestBundle } from './__fixtures__/uk-test-bundle';
import { i18n } from './i18n';
import { resolveApiErrorMessage } from './index';

// R-STR-1 (docs-internal/product/translations.md): client-side error toasts and the default
// fallback texts come from the dictionary, so they follow the active language.

afterEach(async () => {
  await restoreEnglish();
});

function timeoutAfterPost(): ApiError {
  const error = new ApiError('timeout', 0, undefined, 'timeout');
  error.method = 'POST';
  return error;
}

describe('resolveApiErrorMessage in the active language', () => {
  it.each([
    ['en-US', /install(ation)? (folder|directory)/i, /does not exist|not found|missing/i],
    ['uk-UA', /встановленн|інсталяці/i, /не існує|не знайден|відсутн|немає/i],
  ])('says the install folder is missing for that reason (%s)', async (language, folder, gone) => {
    await i18n.changeLanguage(language);

    const { description } = resolveApiErrorMessage(
      new ApiError('x', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'CONFIG_PATH_INVALID',
        message: 'Installation directory does not exist on the host.',
        params: { reason: 'installDirMissing' },
      }),
    );

    expect(description).toMatch(folder);
    expect(description).toMatch(gone);
  });

  it('returns the dictionary text for a lost connection', async () => {
    await switchToUkrainianTestBundle({
      clientErrors: { CONNECTION_LOST: { title: 'uk-lost-title', description: 'uk-lost-desc' } },
    });

    expect(resolveApiErrorMessage(new ApiError('x', 0, undefined, 'network'))).toEqual({
      title: 'uk-lost-title',
      description: 'uk-lost-desc',
    });
  });

  it('returns the dictionary text for a write that timed out', async () => {
    await switchToUkrainianTestBundle({
      clientErrors: { REQUEST_TIMED_OUT: { title: 'uk-timeout-title', description: 'uk-t' } },
    });

    expect(resolveApiErrorMessage(timeoutAfterPost())).toEqual({
      title: 'uk-timeout-title',
      description: 'uk-t',
    });
  });

  it('returns the dictionary text for an unreadable response', async () => {
    await switchToUkrainianTestBundle({
      clientErrors: { UNEXPECTED_RESPONSE: { title: 'uk-unexp-title', description: 'uk-u' } },
    });

    expect(
      resolveApiErrorMessage(new ApiError('x', 200, undefined, 'unexpected-response')),
    ).toEqual({ title: 'uk-unexp-title', description: 'uk-u' });
  });

  it('returns the unexpected-response text for a response that fails its schema', async () => {
    await switchToUkrainianTestBundle({
      clientErrors: { UNEXPECTED_RESPONSE: { title: 'uk-unexp-title', description: 'uk-u' } },
    });

    expect(
      resolveApiErrorMessage(
        new ValidationError('Response schema validation failed', []),
        'fallback-title',
        'fallback-desc',
      ),
    ).toEqual({ title: 'uk-unexp-title', description: 'uk-u' });
  });

  it('uses the dictionary defaults for an unknown error with no fallback', async () => {
    await switchToUkrainianTestBundle({
      shell: { errors: { operationFailed: 'uk-failed', unexpected: 'uk-unexpected' } },
    });

    expect(resolveApiErrorMessage(new ApiError('', 500))).toEqual({
      title: 'uk-failed',
      description: 'uk-unexpected',
    });
  });

  it('gives a schema failure the same English text as an unreadable body in en-US', () => {
    const unreadable = resolveApiErrorMessage(
      new ApiError('x', 200, undefined, 'unexpected-response'),
    );

    expect(resolveApiErrorMessage(new ValidationError('bad', []))).toEqual(unreadable);
    expect(unreadable.title).toBe('Unexpected response');
  });

  it('keeps the English defaults in en-US', () => {
    expect(resolveApiErrorMessage(undefined)).toEqual({
      title: 'Operation Failed',
      description: 'An unexpected error occurred. Please try again.',
    });
  });
});

describe.each(['en-US', 'uk-UA'])('CONFIG_PATH_INVALID messages (%s)', language => {
  const describeFor = async (
    params?: Record<string, string>,
    errorCode = 'CONFIG_PATH_INVALID',
  ) => {
    await i18n.changeLanguage(language);
    return resolveApiErrorMessage(
      new ApiError('x', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: errorCode as 'CONFIG_PATH_INVALID',
        message: 'server text',
        params,
      }),
    ).description;
  };

  it('has a distinct text for every reason, different from the generic one', async () => {
    const generic = await describeFor();
    const texts: string[] = [];
    for (const reason of CONFIG_PATH_INVALID_REASONS) {
      texts.push(await describeFor({ reason, fileName: 'ban.txt' }));
    }

    expect(new Set([generic, ...texts]).size).toBe(CONFIG_PATH_INVALID_REASONS.length + 1);
    expect(texts.join(' ')).not.toMatch(/\{\{|configPathReasons/);
  });

  it('names the file for notRegularFile', async () => {
    expect(await describeFor({ reason: 'notRegularFile', fileName: 'ban.txt' })).toContain(
      'ban.txt',
    );
  });

  it.each([[{}], [{ reason: 'somethingNew' }], [{ reason: '' }]])(
    'uses the generic text for %o',
    async params => {
      expect(await describeFor(params)).toBe(await describeFor());
    },
  );

  it('ignores a reason on another error code', async () => {
    expect(await describeFor({ reason: 'installDirMissing' }, 'CONFIG_WRITE_FAILED')).toBe(
      await describeFor(undefined, 'CONFIG_WRITE_FAILED'),
    );
  });

  it('has a title and description for STEAMCMD_START_FAILED', async () => {
    await i18n.changeLanguage(language);

    const entry = resolveApiErrorMessage(
      new ApiError('x', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'STEAMCMD_START_FAILED',
        message: 'server text',
      }),
    );

    expect(entry.title).toContain('SteamCMD');
    expect(entry.description).toContain('SteamCMD');
    expect(entry.description).not.toContain('server text');
    expect(/[а-яіїє]/i.test(entry.description)).toBe(language === 'uk-UA');
  });
});
