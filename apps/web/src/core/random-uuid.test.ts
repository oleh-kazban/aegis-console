import { afterEach, describe, expect, it, vi } from 'vitest';

import { acquireConfigLockRequestSchema } from '@aegis/api-contracts';

import { randomUuid } from './random-uuid';

const nativeGetRandomValues = crypto.getRandomValues.bind(crypto);
const isContractToken = (token: string) =>
  acquireConfigLockRequestSchema.safeParse({ sessionToken: token }).success;

describe('randomUuid', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns what crypto.randomUUID returns in a secure context', () => {
    const native = '9b2f6c1e-3d4a-4b5c-8d6e-7f8091a2b3c4';
    const getRandomValues = vi.fn();
    vi.stubGlobal('crypto', { randomUUID: () => native, getRandomValues });

    expect(randomUuid()).toBe(native);
    expect(getRandomValues).not.toHaveBeenCalled();
  });

  it('returns a new contract-valid token per call without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: nativeGetRandomValues });

    const first = randomUuid();
    const second = randomUuid();

    expect(isContractToken(first)).toBe(true);
    expect(isContractToken(second)).toBe(true);
    expect(first).not.toBe(second);
  });

  it.each([
    [0x00, '00000000-0000-4000-8000-000000000000'],
    [0xff, 'ffffffff-ffff-4fff-bfff-ffffffffffff'],
  ])('sets the v4 version and variant when every random byte is %i', (byte, expected) => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(byte) });

    const token = randomUuid();

    expect(token).toBe(expected);
    expect(isContractToken(token)).toBe(true);
  });
});
