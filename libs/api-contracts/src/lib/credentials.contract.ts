import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 32;
const PASSWORD_NUMBER = /\d/;
const PASSWORD_LOWER = /[a-z]/;
const PASSWORD_UPPER = /[A-Z]/;
const PASSWORD_SYMBOL = /[!@#$%^&*()_+\-=[\]{}|;':",.<>?/~`\\]/;
const PASSWORD_NO_WHITESPACE = /^\S+$/;

/** Which parts of the password rule a value meets. The web strength bar shows these. */
export function checkPasswordRules(password: string) {
  return {
    lengthOk: password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH,
    number: PASSWORD_NUMBER.test(password),
    symbol: PASSWORD_SYMBOL.test(password),
    upper: PASSWORD_UPPER.test(password),
    lower: PASSWORD_LOWER.test(password),
    noWhitespace: PASSWORD_NO_WHITESPACE.test(password),
  };
}

/** The password rule, once. `subject` names the field in the two length messages. */
export const createPasswordSchema = (subject: string) =>
  z
    .string()
    .min(PASSWORD_MIN_LENGTH, `${subject} must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH, `${subject} must not exceed ${PASSWORD_MAX_LENGTH} characters`)
    .regex(PASSWORD_NUMBER, 'Password must contain at least 1 number')
    .regex(PASSWORD_LOWER, 'Password must contain at least 1 lowercase letter')
    .regex(PASSWORD_UPPER, 'Password must contain at least 1 uppercase letter')
    .regex(PASSWORD_SYMBOL, 'Password must contain at least 1 special symbol')
    .regex(PASSWORD_NO_WHITESPACE, 'Whitespace is not permitted in passwords');

export const passwordSchema = createPasswordSchema('Password');

export const usernameSchema = z
  .string()
  .min(USERNAME_MIN_LENGTH, `Username must be at least ${USERNAME_MIN_LENGTH} characters`)
  .max(USERNAME_MAX_LENGTH, `Username must not exceed ${USERNAME_MAX_LENGTH} characters`)
  .regex(/^[A-Za-z0-9._-]+$/, 'Username may contain only letters, digits, ".", "_" and "-"');
