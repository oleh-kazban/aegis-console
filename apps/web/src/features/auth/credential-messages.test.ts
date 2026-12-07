import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { createPasswordSchema, passwordSchema, usernameSchema } from '@aegis/api-contracts';
import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { translateCredentialMessage } from './credential-messages';

// R-STR-4: the credential rule messages from @aegis/api-contracts are shown in the current
// language. The messages are taken from the contract schemas, so a changed contract text fails here.

const newPasswordSchema = createPasswordSchema('New password');

/** The single message a contract schema gives for `input`. */
function contractMessage(schema: z.ZodType, input: string): string {
  const result = schema.safeParse(input);
  if (result.success) throw new Error(`"${input}" passes the schema`);
  expect(result.error.issues).toHaveLength(1);
  const [issue] = result.error.issues;
  if (!issue) throw new Error('No issue');
  return issue.message;
}

const TOO_LONG = `Ab1!${'a'.repeat(61)}`;

const UK_CREDENTIALS = {
  auth: {
    validation: {
      password: {
        tooShort: 'UK пароль мінімум {{min}}',
        tooLong: 'UK пароль максимум {{max}}',
        newTooShort: 'UK новий пароль мінімум {{min}}',
        newTooLong: 'UK новий пароль максимум {{max}}',
        number: 'UK пароль: цифра',
        lowercase: 'UK пароль: мала літера',
        uppercase: 'UK пароль: велика літера',
        symbol: 'UK пароль: символ',
        whitespace: 'UK пароль: без пробілів',
      },
      username: {
        tooShort: 'UK імʼя: мінімум 3',
        tooLong: 'UK імʼя: максимум 32',
        invalidCharacters: 'UK імʼя: недопустимі символи',
      },
    },
  },
};

const CASES: { rule: string; schema: z.ZodType; input: string; english: string; uk: string }[] = [
  {
    rule: 'password too short',
    schema: passwordSchema,
    input: 'Ab1!',
    english: 'Password must be at least 8 characters',
    uk: 'UK пароль мінімум 8',
  },
  {
    rule: 'password too long',
    schema: passwordSchema,
    input: TOO_LONG,
    english: 'Password must not exceed 64 characters',
    uk: 'UK пароль максимум 64',
  },
  {
    rule: 'new password too short',
    schema: newPasswordSchema,
    input: 'Ab1!',
    english: 'New password must be at least 8 characters',
    uk: 'UK новий пароль мінімум 8',
  },
  {
    rule: 'new password too long',
    schema: newPasswordSchema,
    input: TOO_LONG,
    english: 'New password must not exceed 64 characters',
    uk: 'UK новий пароль максимум 64',
  },
  {
    rule: 'password without a number',
    schema: passwordSchema,
    input: 'Abcdefg!',
    english: 'Password must contain at least 1 number',
    uk: 'UK пароль: цифра',
  },
  {
    rule: 'password without a lowercase letter',
    schema: passwordSchema,
    input: 'ABCDEFG1!',
    english: 'Password must contain at least 1 lowercase letter',
    uk: 'UK пароль: мала літера',
  },
  {
    rule: 'password without an uppercase letter',
    schema: passwordSchema,
    input: 'abcdefg1!',
    english: 'Password must contain at least 1 uppercase letter',
    uk: 'UK пароль: велика літера',
  },
  {
    rule: 'password without a symbol',
    schema: passwordSchema,
    input: 'Abcdefg1',
    english: 'Password must contain at least 1 special symbol',
    uk: 'UK пароль: символ',
  },
  {
    rule: 'password with whitespace',
    schema: passwordSchema,
    input: 'Abc def1!',
    english: 'Whitespace is not permitted in passwords',
    uk: 'UK пароль: без пробілів',
  },
  {
    rule: 'username too short',
    schema: usernameSchema,
    input: 'ab',
    english: 'Username must be at least 3 characters',
    uk: 'UK імʼя: мінімум 3',
  },
  {
    rule: 'username too long',
    schema: usernameSchema,
    input: 'a'.repeat(33),
    english: 'Username must not exceed 32 characters',
    uk: 'UK імʼя: максимум 32',
  },
  {
    rule: 'username with invalid characters',
    schema: usernameSchema,
    input: 'bad name',
    english: 'Username may contain only letters, digits, ".", "_" and "-"',
    uk: 'UK імʼя: недопустимі символи',
  },
];

describe('translateCredentialMessage (R-STR-4)', () => {
  afterEach(async () => {
    await restoreEnglish();
  });

  it.each(CASES)('shows the $rule message unchanged in English', ({ schema, input, english }) => {
    const message = contractMessage(schema, input);

    expect(message).toBe(english);
    expect(translateCredentialMessage(message)).toBe(english);
  });

  it.each(CASES)(
    'shows the $rule message from the dictionary in Ukrainian',
    async ({ schema, input, uk }) => {
      const message = contractMessage(schema, input);
      await switchToUkrainianTestBundle(UK_CREDENTIALS);

      expect(translateCredentialMessage(message)).toBe(uk);
    },
  );

  it('returns an unknown message unchanged', async () => {
    await switchToUkrainianTestBundle(UK_CREDENTIALS);

    expect(translateCredentialMessage('Something else went wrong')).toBe(
      'Something else went wrong',
    );
  });

  it('returns undefined when there is no message', () => {
    expect(translateCredentialMessage(undefined)).toBeUndefined();
  });
});
