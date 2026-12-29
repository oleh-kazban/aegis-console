import { afterEach, describe, expect, it } from 'vitest';

import { ApiError, ValidationError } from '@aegis/api-client';

import { restoreEnglish, switchToUkrainianTestBundle } from './__fixtures__/uk-test-bundle';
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
