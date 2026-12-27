import { randomInt } from 'node:crypto';

import { passwordSchema } from '@aegis/api-contracts';

// No 0 O 1 l I: the password is read aloud or retyped.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+?';
const LENGTH = 16;

export function generateTemporaryPassword(): string {
  for (;;) {
    const password = Array.from({ length: LENGTH }, () =>
      ALPHABET.charAt(randomInt(ALPHABET.length)),
    ).join('');
    if (passwordSchema.safeParse(password).success) return password;
  }
}
