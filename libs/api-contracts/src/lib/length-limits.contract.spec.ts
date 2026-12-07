import { describe, expect, it } from 'vitest';

import {
  RCON_PASSWORD_MAX_LENGTH,
  RCON_PASSWORD_MIN_LENGTH,
  rconPasswordSchema,
  SERVER_NAME_MAX_LENGTH,
  serverNameSchema,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  usernameSchema,
} from '../index';

// CR-4: the web app reads these limits from the contracts instead of copying the numbers.

describe('exported length limits', () => {
  it('keeps the current limit values', () => {
    expect({
      SERVER_NAME_MAX_LENGTH,
      RCON_PASSWORD_MIN_LENGTH,
      RCON_PASSWORD_MAX_LENGTH,
      USERNAME_MIN_LENGTH,
      USERNAME_MAX_LENGTH,
    }).toEqual({
      SERVER_NAME_MAX_LENGTH: 64,
      RCON_PASSWORD_MIN_LENGTH: 6,
      RCON_PASSWORD_MAX_LENGTH: 32,
      USERNAME_MIN_LENGTH: 3,
      USERNAME_MAX_LENGTH: 32,
    });
  });
});

describe('serverNameSchema length', () => {
  it('accepts a name at the maximum length', () => {
    expect(serverNameSchema.safeParse('a'.repeat(SERVER_NAME_MAX_LENGTH)).success).toBe(true);
  });

  it('rejects a name one character over the maximum', () => {
    expect(serverNameSchema.safeParse('a'.repeat(SERVER_NAME_MAX_LENGTH + 1)).success).toBe(false);
  });
});

describe('rconPasswordSchema length', () => {
  it('accepts a password at the minimum length', () => {
    expect(rconPasswordSchema.safeParse('a'.repeat(RCON_PASSWORD_MIN_LENGTH)).success).toBe(true);
  });

  it('rejects a password one character under the minimum', () => {
    expect(rconPasswordSchema.safeParse('a'.repeat(RCON_PASSWORD_MIN_LENGTH - 1)).success).toBe(
      false,
    );
  });

  it('accepts a password at the maximum length', () => {
    expect(rconPasswordSchema.safeParse('a'.repeat(RCON_PASSWORD_MAX_LENGTH)).success).toBe(true);
  });

  it('rejects a password one character over the maximum', () => {
    expect(rconPasswordSchema.safeParse('a'.repeat(RCON_PASSWORD_MAX_LENGTH + 1)).success).toBe(
      false,
    );
  });
});

describe('usernameSchema length', () => {
  it('accepts a username at the minimum length', () => {
    expect(usernameSchema.safeParse('a'.repeat(USERNAME_MIN_LENGTH)).success).toBe(true);
  });

  it('rejects a username one character under the minimum', () => {
    expect(usernameSchema.safeParse('a'.repeat(USERNAME_MIN_LENGTH - 1)).success).toBe(false);
  });

  it('accepts a username at the maximum length', () => {
    expect(usernameSchema.safeParse('a'.repeat(USERNAME_MAX_LENGTH)).success).toBe(true);
  });

  it('rejects a username one character over the maximum', () => {
    expect(usernameSchema.safeParse('a'.repeat(USERNAME_MAX_LENGTH + 1)).success).toBe(false);
  });
});
