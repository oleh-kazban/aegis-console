import { describe, expect, it } from 'vitest';

import {
  PORT_MAX,
  PORT_MIN,
  RCON_PASSWORD_MAX_LENGTH,
  RCON_PASSWORD_MIN_LENGTH,
  SERVER_NAME_MAX_LENGTH,
} from '@aegis/api-contracts';

import { portRangeMessage, translateServerIssue } from './server-validation-messages';

// Assumed signature (CR-4): translateServerIssue(issue, field), where field is
// 'name' | 'rconPassword' | 'rconIp'. The too_big fallback belongs to the name field only.

describe('server validation messages', () => {
  it('portRangeMessage names the contract port limits', () => {
    expect(portRangeMessage()).toBe(`Port must be between ${PORT_MIN} and ${PORT_MAX}.`);
  });

  it('translates a known contract message', () => {
    expect(
      translateServerIssue(
        {
          code: 'custom',
          message: `RCON password must be between ${RCON_PASSWORD_MIN_LENGTH} and ${RCON_PASSWORD_MAX_LENGTH} characters`,
        },
        'rconPassword',
      ),
    ).toBe(
      `RCON password must be between ${RCON_PASSWORD_MIN_LENGTH} and ${RCON_PASSWORD_MAX_LENGTH} characters`,
    );
  });

  it('translates a too_big issue on the name field as the server name limit', () => {
    expect(
      translateServerIssue({ code: 'too_big', message: 'Too big: expected <=64' }, 'name'),
    ).toBe(`Server name must not exceed ${SERVER_NAME_MAX_LENGTH} characters.`);
  });

  it('returns an unknown too_big issue on the RCON password field unchanged', () => {
    expect(
      translateServerIssue({ code: 'too_big', message: 'Too big: expected <=32' }, 'rconPassword'),
    ).toBe('Too big: expected <=32');
  });

  it('returns the original message for an unknown issue', () => {
    expect(
      translateServerIssue({ code: 'invalid_type', message: 'Expected string' }, 'rconIp'),
    ).toBe('Expected string');
  });
});
