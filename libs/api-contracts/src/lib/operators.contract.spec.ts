import { describe, expect, it } from 'vitest';

import {
  createOperatorRequestSchema,
  operatorIdParamSchema,
  operatorSchema,
  operatorSessionParamSchema,
  updateOperatorRequestSchema,
} from './operators.contract';

const ID = '00000000-0000-4000-8000-000000000000';

describe('operators contract', () => {
  it.each(['abc', 'a'.repeat(32), 'a.b_c-9'])('accepts the username %j (AC-5)', username => {
    expect(createOperatorRequestSchema.safeParse({ username }).success).toBe(true);
  });

  it.each(['', 'ab', 'a'.repeat(33), 'has space', 'a@b'])(
    'rejects the username %j (AC-5)',
    username => {
      expect(createOperatorRequestSchema.safeParse({ username }).success).toBe(false);
    },
  );

  it('requires a boolean disabled flag', () => {
    expect(updateOperatorRequestSchema.safeParse({ disabled: 'true' }).success).toBe(false);
    expect(updateOperatorRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects ids that are not UUIDs (AC-3)', () => {
    expect(operatorIdParamSchema.safeParse({ id: '1' }).success).toBe(false);
    expect(operatorSessionParamSchema.safeParse({ id: ID, sessionId: '1' }).success).toBe(false);
  });

  it('strips a password hash from an operator', () => {
    const parsed = operatorSchema.parse({
      id: ID,
      username: 'helper',
      displayName: null,
      role: 'admin',
      disabled: false,
      mustChangePassword: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      lastLoginAt: null,
      passwordHash: 'secret',
    });

    expect(parsed).not.toHaveProperty('passwordHash');
  });
});
