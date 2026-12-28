import { describe, expect, it } from 'vitest';

import { AUDIT_ACTIONS, AUDIT_PAGE_SIZE, auditQuerySchema } from './audit.contract';

describe('audit contract', () => {
  it('has 66 distinct actions and pages of 25', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(66);
    expect(AUDIT_ACTIONS).toHaveLength(66);
    expect(AUDIT_PAGE_SIZE).toBe(25);
  });

  it('defaults to page 1 with failed sign-ins shown and no filters (AC-12)', () => {
    expect(auditQuerySchema.parse({})).toEqual({ page: 1, failedSignIns: 'true' });
  });

  it('accepts the scheduler or a user as operator, and a server id', () => {
    const serverId = '11111111-1111-4111-a111-111111111111';

    expect(auditQuerySchema.parse({ page: '3', actor: 'system', serverId })).toMatchObject({
      page: 3,
      actor: 'system',
      serverId,
    });
    expect(auditQuerySchema.parse({ actor: 'user:alice' }).actor).toBe('user:alice');
    expect(auditQuerySchema.safeParse({ actor: `user:${'a'.repeat(195)}` }).success).toBe(true);
  });

  it.each([
    { page: 0 },
    { page: -1 },
    { actor: 'alice' },
    { actor: `user:${'a'.repeat(196)}` },
    { serverId: '1' },
    { failedSignIns: 'no' },
  ])('rejects %j', query => {
    expect(auditQuerySchema.safeParse(query).success).toBe(false);
  });
});
