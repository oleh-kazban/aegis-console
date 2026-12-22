import { describe, expect, it } from 'vitest';

import { deleteServerModQuerySchema } from './mod.contract';
import { serverUpdateStatusQuerySchema } from './server-update.contract';

describe.each([
  ['deleteServerModQuerySchema', deleteServerModQuerySchema, 'deleteCache'],
  ['serverUpdateStatusQuerySchema', serverUpdateStatusQuerySchema, 'refresh'],
] as const)('%s', (_name, schema, key) => {
  it.each([[true], ['true'], ['1']])('reads %s as true', value => {
    expect(schema.parse({ [key]: value })[key as never]).toBe(true);
  });

  it.each([[false], ['false'], ['0']])('reads %s as false', value => {
    expect(schema.parse({ [key]: value })[key as never]).toBe(false);
  });

  it('defaults to false', () => {
    expect(schema.parse({})[key as never]).toBe(false);
  });

  it('rejects an unknown string', () => {
    expect(schema.safeParse({ [key]: 'yes' }).success).toBe(false);
  });
});
