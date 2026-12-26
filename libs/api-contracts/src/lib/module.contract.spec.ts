import { describe, expect, it } from 'vitest';

import { apiErrorCodeSchema } from './error.contract';
import { serverModuleSchema, updateServerModuleSchema } from './module.contract';

describe('module contracts', () => {
  it.each(['auto', 'on', 'off'])('accepts the state %s', state => {
    expect(updateServerModuleSchema.parse({ state })).toEqual({ state });
  });

  it.each([
    ['a missing state', {}],
    ['another value', { state: 'ON' }],
    ['a boolean', { state: true }],
    ['an extra field', { state: 'on', active: true }],
    ['no object', 'on'],
  ])('rejects %s', (_name, body) => {
    expect(updateServerModuleSchema.safeParse(body).success).toBe(false);
  });

  it('requires state, detected and active on a module item', () => {
    const item = { id: 'expansion-ai', state: 'auto', detected: false, active: false };

    expect(serverModuleSchema.parse(item)).toEqual(item);
    expect(serverModuleSchema.safeParse({ id: 'expansion-ai' }).success).toBe(false);
  });

  it('knows the MODULE_UNAVAILABLE error code', () => {
    expect(apiErrorCodeSchema.safeParse('MODULE_UNAVAILABLE').success).toBe(true);
  });
});
