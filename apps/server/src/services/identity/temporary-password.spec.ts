import { describe, expect, it } from 'vitest';

import { passwordSchema } from '@aegis/api-contracts';

import { generateTemporaryPassword } from './temporary-password';

describe('generateTemporaryPassword (AC-4, NFR-3)', () => {
  const samples = Array.from({ length: 200 }, generateTemporaryPassword);

  it('always meets the password rule', () => {
    expect(samples.filter(p => !passwordSchema.safeParse(p).success)).toEqual([]);
  });

  it('is 16 characters without the look-alikes 0 O 1 l I', () => {
    expect(samples.filter(p => p.length !== 16 || /[0O1lI]/.test(p))).toEqual([]);
  });

  it('does not repeat', () => {
    expect(new Set(samples).size).toBe(samples.length);
  });
});
