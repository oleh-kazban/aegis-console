import { describe, expect, it } from 'vitest';

import {
  DEFAULT_GAME_PORT,
  DEFAULT_QUERY_PORT,
  DEFAULT_RCON_PORT,
  PORT_MAX,
  PORT_MIN,
  portSchema,
} from './server-defaults';

describe('server defaults', () => {
  it('keeps the documented values', () => {
    expect([DEFAULT_GAME_PORT, DEFAULT_QUERY_PORT, DEFAULT_RCON_PORT]).toEqual([2302, 27016, 2310]);
    expect([PORT_MIN, PORT_MAX]).toEqual([1024, 65535]);
  });

  it('accepts ports inside the range and refuses the rest', () => {
    expect(portSchema.safeParse(PORT_MIN).success).toBe(true);
    expect(portSchema.safeParse(PORT_MAX).success).toBe(true);
    expect(portSchema.safeParse(PORT_MIN - 1).success).toBe(false);
    expect(portSchema.safeParse(PORT_MAX + 1).success).toBe(false);
    expect(portSchema.safeParse(2302.5).success).toBe(false);
  });
});
