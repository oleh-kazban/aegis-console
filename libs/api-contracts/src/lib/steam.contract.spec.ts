import { describe, expect, it } from 'vitest';

import { apiErrorCodeSchema } from './error.contract';
import {
  isSafeSteamArg,
  isSafeSteamUsername,
  STEAM_APP_IDS,
  STEAM_GUARD_TIMEOUT_SECONDS,
  STEAM_SIGNIN_FAILURE_CODES,
  STEAM_STORAGE_DANGER_FREE_BYTES,
  STEAM_STORAGE_MIN_FREE_BYTES,
  STEAM_STORAGE_WARNING_FREE_BYTES,
  steamAuthFailedEventSchema,
  steamAuthModeSchema,
  steamChallengeAbortSchema,
  steamChallengeEventSchema,
  steamChallengeResponseSchema,
  steamChallengeTypeSchema,
  steamDiagnosticsResultSchema,
  steamSessionStatusSchema,
  steamSettingsSchema,
  steamSignInFailureCodeSchema,
  storageCapacitySchema,
  storageStatsSchema,
  updateSteamSettingsSchema,
} from './steam.contract';

describe('Steam Contracts (libs/api-contracts)', () => {
  describe('Constants & Enums', () => {
    it('defines canonical Steam App IDs for DayZ server ecosystem', () => {
      expect(STEAM_APP_IDS.DAYZ_SERVER_STABLE).toBe(223350);
      expect(STEAM_APP_IDS.DAYZ_SERVER_EXPERIMENTAL).toBe(1042420);
      expect(STEAM_APP_IDS.DAYZ_WORKSHOP).toBe(221100);
    });

    it('validates auth modes and rejects arbitrary strings', () => {
      expect(steamAuthModeSchema.parse('anonymous')).toBe('anonymous');
      expect(steamAuthModeSchema.parse('account')).toBe('account');
      expect(() => steamAuthModeSchema.parse('oauth')).toThrow();
      expect(() => steamAuthModeSchema.parse('')).toThrow();
    });

    it('validates session statuses and rejects invalid enum members', () => {
      expect(steamSessionStatusSchema.parse('UNAUTHENTICATED')).toBe('UNAUTHENTICATED');
      expect(steamSessionStatusSchema.parse('AUTHENTICATED')).toBe('AUTHENTICATED');
      expect(steamSessionStatusSchema.parse('CHALLENGE_REQUIRED')).toBe('CHALLENGE_REQUIRED');
      expect(steamSessionStatusSchema.parse('EXPIRED')).toBe('EXPIRED');
      expect(() => steamSessionStatusSchema.parse('PENDING')).toThrow();
    });

    it('validates challenge types (OTP_CODE vs MOBILE_PUSH)', () => {
      expect(steamChallengeTypeSchema.parse('OTP_CODE')).toBe('OTP_CODE');
      expect(steamChallengeTypeSchema.parse('MOBILE_PUSH')).toBe('MOBILE_PUSH');
      expect(() => steamChallengeTypeSchema.parse('EMAIL')).toThrow();
    });
  });

  describe('steamSettingsSchema', () => {
    const validSettings = {
      id: 'default',
      steamCmdPath: 'C:\\steamcmd\\steamcmd.exe',
      steamWorkshopPath: 'C:\\DayZServer\\steamapps\\workshop',
      steamMetaPath: 'C:\\DayZServer\\steamapps',
      authMode: 'anonymous' as const,
      steamUsername: null,
      hasPassword: false,
      gameServerAppId: 223350,
      workshopAppId: 221100,
      branch: 'public',
      hasBranchPassword: false,
      hasSteamWebApiKey: false,
      sessionStatus: 'UNAUTHENTICATED' as const,
      createdAt: '2026-11-09T18:00:00.000Z',
      updatedAt: '2026-11-09T18:00:00.000Z',
    };

    it('parses a valid Steam settings DTO', () => {
      const parsed = steamSettingsSchema.parse(validSettings);
      expect(parsed.id).toBe('default');
      expect(parsed.gameServerAppId).toBe(223350);
      expect(parsed.workshopAppId).toBe(221100);
      expect(parsed.hasPassword).toBe(false);
      expect(parsed.storageStats).toBeUndefined();
    });

    it.each(['+quit', 'na\u0000me', 'name\n'])(
      'still parses a stored username that the update contract now refuses (%j) (AC-4)',
      steamUsername => {
        expect(steamSettingsSchema.parse({ ...validSettings, steamUsername }).steamUsername).toBe(
          steamUsername,
        );
      },
    );

    it('validates steamSettingsSchema with optional storageStats (REQ-13)', () => {
      const withStats = {
        ...validSettings,
        storageStats: {
          workshop: {
            totalBytes: 200 * 1024 * 1024 * 1024,
            freeBytes: 85 * 1024 * 1024 * 1024,
          },
          meta: {
            totalBytes: 200 * 1024 * 1024 * 1024,
            freeBytes: 120 * 1024 * 1024 * 1024,
          },
        },
      };

      const parsed = steamSettingsSchema.parse(withStats);
      expect(parsed.storageStats?.workshop?.freeBytes).toBe(85 * 1024 * 1024 * 1024);
      expect(parsed.storageStats?.meta?.totalBytes).toBe(200 * 1024 * 1024 * 1024);
    });

    it('accepts valid POSIX absolute paths for steam paths', () => {
      const posixSettings = {
        ...validSettings,
        steamCmdPath: '/usr/games/steamcmd',
        steamWorkshopPath: '/var/dayz/workshop',
        steamMetaPath: '/var/dayz/steamapps',
      };
      const parsed = steamSettingsSchema.parse(posixSettings);
      expect(parsed.steamCmdPath).toBe('/usr/games/steamcmd');
    });

    it('accepts all three paths as null (unset) (AC-1)', () => {
      const parsed = steamSettingsSchema.parse({
        ...validSettings,
        steamCmdPath: null,
        steamWorkshopPath: null,
        steamMetaPath: null,
      });
      expect(parsed.steamCmdPath).toBeNull();
      expect(parsed.steamWorkshopPath).toBeNull();
      expect(parsed.steamMetaPath).toBeNull();
    });

    it.each(['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const)(
      'still requires %s to be present in the response',
      field => {
        const withoutField: Record<string, unknown> = { ...validSettings };
        delete withoutField[field];
        expect(steamSettingsSchema.safeParse(withoutField).success).toBe(false);
      },
    );

    it('rejects paths with directory traversal sequences (GUARD-01)', () => {
      expect(() =>
        steamSettingsSchema.parse({
          ...validSettings,
          steamCmdPath: 'C:\\steamcmd\\..\\secret\\cmd.exe',
        }),
      ).toThrow();

      expect(() =>
        steamSettingsSchema.parse({
          ...validSettings,
          steamWorkshopPath: '/var/dayz/../../etc',
        }),
      ).toThrow();
    });

    it('rejects paths containing null bytes', () => {
      expect(() =>
        steamSettingsSchema.parse({
          ...validSettings,
          steamCmdPath: 'C:\\steamcmd\\bin\0evil.exe',
        }),
      ).toThrow();
    });

    it('rejects non-positive and non-integer App IDs (REQ-02)', () => {
      expect(() =>
        steamSettingsSchema.parse({
          ...validSettings,
          gameServerAppId: 0,
        }),
      ).toThrow();

      expect(() =>
        steamSettingsSchema.parse({
          ...validSettings,
          gameServerAppId: -223350,
        }),
      ).toThrow();

      expect(() =>
        steamSettingsSchema.parse({
          ...validSettings,
          workshopAppId: 221100.5,
        }),
      ).toThrow();
    });

    it('rejects branch names containing shell metacharacters or whitespace (REQ-02)', () => {
      const invalidBranches = [
        'branch with spaces',
        'branch;rm -rf /',
        'branch`echo evil`',
        'branch$VAR',
        'branch&evil',
        'branch|evil',
      ];

      for (const branch of invalidBranches) {
        expect(() =>
          steamSettingsSchema.parse({
            ...validSettings,
            branch,
          }),
        ).toThrow();
      }
    });

    it('accepts valid alphanumeric, dot, underscore, and hyphen branch names', () => {
      const validBranches = ['public', 'experimental', 'beta_1.24-test', 'dev.build-42'];
      for (const branch of validBranches) {
        const parsed = steamSettingsSchema.parse({
          ...validSettings,
          branch,
        });
        expect(parsed.branch).toBe(branch);
      }
    });
  });

  describe('updateSteamSettingsSchema', () => {
    it('accepts empty object for partial updates', () => {
      const parsed = updateSteamSettingsSchema.parse({});
      expect(parsed).toEqual({});
    });

    it('accepts partial update with dedicated credentials and branch parameters', () => {
      const dto = {
        authMode: 'account' as const,
        steamUsername: 'dayz_operator',
        steamPassword: 'SuperSecretPassword123!',
        branch: 'experimental',
        branchPassword: 'beta-password-99',
      };
      const parsed = updateSteamSettingsSchema.parse(dto);
      expect(parsed.authMode).toBe('account');
      expect(parsed.steamUsername).toBe('dayz_operator');
      expect(parsed.steamPassword).toBe('SuperSecretPassword123!');
      expect(parsed.branchPassword).toBe('beta-password-99');
    });

    it('rejects invalid path format in partial updates (GUARD-01)', () => {
      expect(() =>
        updateSteamSettingsSchema.parse({
          steamWorkshopPath: 'C:\\valid\\..\\traversal\\workshop',
        }),
      ).toThrow();
    });

    it.each(['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const)(
      'accepts null for %s to clear it (AC-7)',
      field => {
        expect(updateSteamSettingsSchema.parse({ [field]: null })).toEqual({ [field]: null });
      },
    );

    it.each(['steamCmdPath', 'steamWorkshopPath', 'steamMetaPath'] as const)(
      'refuses an empty string for %s and reports the field (AC-7)',
      field => {
        const result = updateSteamSettingsSchema.safeParse({ [field]: '' });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.path).toEqual([field]);
      },
    );

    it('keeps the old payload shape with three non-empty paths (AC-12)', () => {
      const dto = {
        steamCmdPath: '/opt/steamcmd/steamcmd.sh',
        steamWorkshopPath: 'D:\\DayZ\\workshop',
        steamMetaPath: '/srv/steamapps',
      };
      expect(updateSteamSettingsSchema.parse(dto)).toEqual(dto);
    });

    it('rejects invalid App ID in partial updates', () => {
      expect(() =>
        updateSteamSettingsSchema.parse({
          workshopAppId: -1,
        }),
      ).toThrow();
    });

    it('accepts nullable steamWebApiKey up to 128 chars and rejects longer keys', () => {
      expect(
        updateSteamSettingsSchema.parse({ steamWebApiKey: 'A'.repeat(128) }).steamWebApiKey,
      ).toBe('A'.repeat(128));
      expect(updateSteamSettingsSchema.parse({ steamWebApiKey: null }).steamWebApiKey).toBeNull();
      expect(() => updateSteamSettingsSchema.parse({ steamWebApiKey: 'A'.repeat(129) })).toThrow();
    });
  });

  describe('steamUsername content', () => {
    it('refuses a steamUsername that starts with + and reports the field', () => {
      const result = updateSteamSettingsSchema.safeParse({ steamUsername: '+quit' });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['steamUsername']);
    });
  });

  describe('steamUsername rules (AC-1)', () => {
    const fieldIssue = (steamUsername: unknown) => {
      const result = updateSteamSettingsSchema.safeParse({ steamUsername });
      return result.success ? undefined : result.error.issues[0];
    };

    it.each(['+quit', '+', '+login', '+@sSteamCmdForcePlatformType'])(
      'refuses a steamUsername starting with a plus sign (%j)',
      steamUsername => {
        expect(fieldIssue(steamUsername)?.path).toEqual(['steamUsername']);
        expect(fieldIssue(steamUsername)?.message).toBe(
          'The username cannot start with a plus sign.',
        );
      },
    );

    it.each([
      'name\u0000',
      'na\u0000me',
      'name\n',
      'na\nme',
      'na\rme',
      'na\tme',
      '\u001fname',
      'name\u007f',
      'na\u0085me',
      'na\u2028me',
      'na\u2029me',
    ])('refuses a steamUsername with a control character or line break (%j)', steamUsername => {
      expect(fieldIssue(steamUsername)?.path).toEqual(['steamUsername']);
      expect(fieldIssue(steamUsername)?.message).toBe(
        'The username cannot contain a line break or a control character.',
      );
    });

    it.each([
      'dayz_operator',
      'Operator.42',
      'a+b',
      'name-with-dash',
      ' spaced',
      '\u00dcn\u00efcode',
    ])('accepts an ordinary steamUsername (%j)', steamUsername => {
      expect(updateSteamSettingsSchema.parse({ steamUsername }).steamUsername).toBe(steamUsername);
    });

    it('accepts a null and an omitted steamUsername', () => {
      expect(updateSteamSettingsSchema.parse({ steamUsername: null }).steamUsername).toBeNull();
      expect(updateSteamSettingsSchema.parse({}).steamUsername).toBeUndefined();
    });
  });

  describe('isSafeSteamUsername', () => {
    it('is true for an ordinary or empty username', () => {
      expect(isSafeSteamUsername('dayz_operator')).toBe(true);
      expect(isSafeSteamUsername('a+b')).toBe(true);
      expect(isSafeSteamUsername('\u00dcn\u00efcode')).toBe(true);
      expect(isSafeSteamUsername('')).toBe(true);
    });

    it.each([
      '+quit',
      'na\u0000me',
      'name\n',
      'na\rme',
      'name\u007f',
      'na\u0085me',
      'na\u2028me',
      'na\u2029me',
    ])('is false for %j', username => {
      expect(isSafeSteamUsername(username)).toBe(false);
    });
  });

  describe.each([
    ['steamPassword', 'The password'],
    ['branchPassword', 'The branch password'],
  ] as const)('%s length and content (AC-2)', (field, label) => {
    const issueFor = (value: string) => {
      const result = updateSteamSettingsSchema.safeParse({ [field]: value });
      return result.success ? undefined : result.error.issues[0];
    };

    it('accepts exactly 128 characters', () => {
      const value = 'p'.repeat(128);
      expect(updateSteamSettingsSchema.parse({ [field]: value })[field]).toBe(value);
    });

    it('refuses 129 characters with a field error', () => {
      expect(issueFor('p'.repeat(129))?.path).toEqual([field]);
      expect(issueFor('p'.repeat(129))?.message).toBe(`${label} can be at most 128 characters.`);
    });

    // branchPassword is trimmed first, so a trailing line break is stripped, not refused (SR-2 follow-up).
    const lineBreaks = ['pass\nword', 'pass\rword'];
    if (field === 'steamPassword') lineBreaks.push('password\r\n');
    it.each(lineBreaks)('refuses a line break (%j) with a field error', value => {
      expect(issueFor(value)?.path).toEqual([field]);
      expect(issueFor(value)?.message).toBe(`${label} cannot contain a line break.`);
    });

    it.each(['pass\u0000word', '\u0000'])('refuses a NUL (%j) with a field error', value => {
      expect(issueFor(value)?.path).toEqual([field]);
      expect(issueFor(value)?.message).toBe(`${label} cannot contain a NUL character.`);
    });
  });

  describe('branch and branchPassword argv safety (SR-2)', () => {
    it.each(['public', 'experimental', 'stable_1.28'])('accepts the branch %j', branch => {
      expect(updateSteamSettingsSchema.parse({ branch }).branch).toBe(branch);
    });

    it.each(['-beta', '+quit', 'a b', 'a\tb', 'a\nb'])('rejects the branch %j', branch => {
      const result = updateSteamSettingsSchema.safeParse({ branch });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['branch']);
    });

    it('accepts the branch password beta-password-99', () => {
      expect(
        updateSteamSettingsSchema.parse({ branchPassword: 'beta-password-99' }).branchPassword,
      ).toBe('beta-password-99');
    });

    it('trims the branch password before validating it', () => {
      expect(
        updateSteamSettingsSchema.parse({ branchPassword: '  trimmed  ' }).branchPassword,
      ).toBe('trimmed');
      expect(
        updateSteamSettingsSchema.parse({ branchPassword: 'trimmed\r\n' }).branchPassword,
      ).toBe('trimmed');
    });

    it('turns a whitespace-only branch password into an empty string (the schema has no minimum length)', () => {
      expect(updateSteamSettingsSchema.parse({ branchPassword: '   ' }).branchPassword).toBe('');
    });

    it('accepts an omitted branchPassword', () => {
      expect(updateSteamSettingsSchema.parse({}).branchPassword).toBeUndefined();
    });

    it('rejects a branch password that starts with a sign only after trimming', () => {
      const result = updateSteamSettingsSchema.safeParse({ branchPassword: '  +pw  ' });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['branchPassword']);
    });

    it.each(['-pw', '+pw', 'pass word', 'pass\tword', 'pass\u0001word'])(
      'rejects the branch password %j on the branchPassword field',
      branchPassword => {
        const result = updateSteamSettingsSchema.safeParse({ branchPassword });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.path).toEqual(['branchPassword']);
      },
    );

    it.each([
      ['public', true],
      ['beta-password-99', true],
      ['-x', false],
      ['+x', false],
      ['a b', false],
      ['a\u0000b', false],
    ])('isSafeSteamArg(%j) is %s', (value, expected) => {
      expect(isSafeSteamArg(value)).toBe(expected);
    });
  });

  it('still accepts a null branchPassword', () => {
    expect(updateSteamSettingsSchema.parse({ branchPassword: null }).branchPassword).toBeNull();
  });

  describe('steamPassword line breaks (AC-4)', () => {
    it.each(['pass\nword', 'pass\rword', 'pass\r\nword', 'password\n'])(
      'rejects a steamPassword with a line break (%j) and reports the field',
      steamPassword => {
        const result = updateSteamSettingsSchema.safeParse({ steamPassword });
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0]?.path).toEqual(['steamPassword']);
          expect(result.error.issues[0]?.message).toBe('The password cannot contain a line break.');
        }
      },
    );

    it('accepts a steamPassword with spaces and symbols but no line break', () => {
      const password = 'a b!"#$%&\'\\';
      expect(updateSteamSettingsSchema.parse({ steamPassword: password }).steamPassword).toBe(
        password,
      );
    });
  });

  describe('sign-in failure codes and steam.auth.failed event (AC-9, AC-10, AC-12)', () => {
    it('lists exactly the two failure codes', () => {
      expect([...STEAM_SIGNIN_FAILURE_CODES]).toEqual([
        'STEAM_PASSWORD_REJECTED',
        'STEAM_LOGIN_FAILED',
      ]);
    });

    it.each(['STEAM_LOGIN_PROMPT_TIMEOUT', 'VALIDATION_FAILED'])(
      'no longer accepts %s as a sign-in failure code or event code',
      code => {
        expect(steamSignInFailureCodeSchema.safeParse(code).success).toBe(false);
        expect(steamAuthFailedEventSchema.safeParse({ code }).success).toBe(false);
      },
    );

    it('accepts each failure code and rejects others', () => {
      for (const code of STEAM_SIGNIN_FAILURE_CODES) {
        expect(steamSignInFailureCodeSchema.parse(code)).toBe(code);
      }
      expect(() => steamSignInFailureCodeSchema.parse('SESSION_CLEAR_FAILED')).toThrow();
    });

    it('registers the new codes as API error codes', () => {
      for (const code of ['STEAM_PASSWORD_REJECTED', 'STEAM_LOGIN_FAILED']) {
        expect(apiErrorCodeSchema.parse(code)).toBe(code);
      }
    });

    it('has no STEAM_LOGIN_PROMPT_TIMEOUT API error code', () => {
      expect(apiErrorCodeSchema.safeParse('STEAM_LOGIN_PROMPT_TIMEOUT').success).toBe(false);
    });

    it('parses an event with only a code', () => {
      expect(steamAuthFailedEventSchema.parse({ code: 'STEAM_PASSWORD_REJECTED' })).toEqual({
        code: 'STEAM_PASSWORD_REJECTED',
      });
    });

    it('parses STEAM_LOGIN_FAILED with a reason', () => {
      expect(
        steamAuthFailedEventSchema.parse({
          code: 'STEAM_LOGIN_FAILED',
          reason: 'Rate Limit Exceeded',
        }),
      ).toEqual({ code: 'STEAM_LOGIN_FAILED', reason: 'Rate Limit Exceeded' });
    });

    it('accepts a reason of 200 characters and rejects 201', () => {
      expect(
        steamAuthFailedEventSchema.safeParse({
          code: 'STEAM_LOGIN_FAILED',
          reason: 'a'.repeat(200),
        }).success,
      ).toBe(true);
      expect(
        steamAuthFailedEventSchema.safeParse({
          code: 'STEAM_LOGIN_FAILED',
          reason: 'a'.repeat(201),
        }).success,
      ).toBe(false);
    });

    it('rejects an unknown code and a missing code', () => {
      expect(steamAuthFailedEventSchema.safeParse({ code: 'NOPE' }).success).toBe(false);
      expect(steamAuthFailedEventSchema.safeParse({}).success).toBe(false);
    });
  });

  describe('2FA Challenge Schemas (REQ-05, REQ-06)', () => {
    it('parses valid steamChallengeEventSchema with default 90-second timeout', () => {
      const event = {
        challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
        type: 'OTP_CODE' as const,
        createdAt: '2026-11-09T18:30:00.000Z',
      };
      const parsed = steamChallengeEventSchema.parse(event);
      expect(parsed.challengeId).toBe('c8273645-1234-4567-89ab-cdef01234567');
      expect(parsed.timeoutSeconds).toBe(90);
      expect(parsed.type).toBe('OTP_CODE');
    });

    it('rejects challenge event with invalid UUID or non-ISO timestamp', () => {
      expect(() =>
        steamChallengeEventSchema.parse({
          challengeId: 'not-a-uuid',
          type: 'OTP_CODE',
          createdAt: '2026-11-09T18:30:00.000Z',
        }),
      ).toThrow();

      expect(() =>
        steamChallengeEventSchema.parse({
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          type: 'OTP_CODE',
          createdAt: 'invalid-date',
        }),
      ).toThrow();
    });

    it('steamChallengeResponseSchema enforces exactly 5 uppercase alphanumeric characters (REQ-06)', () => {
      const valid = steamChallengeResponseSchema.parse({
        challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
        code: '8K9B2',
      });
      expect(valid.code).toBe('8K9B2');

      // Lowercase rejected
      expect(() =>
        steamChallengeResponseSchema.parse({
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8k9b2',
        }),
      ).toThrow();

      // Too short
      expect(() =>
        steamChallengeResponseSchema.parse({
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8K9B',
        }),
      ).toThrow();

      // Too long
      expect(() =>
        steamChallengeResponseSchema.parse({
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8K9B2X',
        }),
      ).toThrow();

      // Special characters rejected
      expect(() =>
        steamChallengeResponseSchema.parse({
          challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
          code: '8K-B2',
        }),
      ).toThrow();
    });

    it('steamChallengeAbortSchema validates challenge UUID', () => {
      const valid = steamChallengeAbortSchema.parse({
        challengeId: 'c8273645-1234-4567-89ab-cdef01234567',
      });
      expect(valid.challengeId).toBe('c8273645-1234-4567-89ab-cdef01234567');

      expect(() =>
        steamChallengeAbortSchema.parse({
          challengeId: 'invalid-id',
        }),
      ).toThrow();
    });
  });

  describe('steamDiagnosticsResultSchema (REQ-07)', () => {
    it('parses complete diagnostic probe payload', () => {
      const diagData = {
        success: true,
        steamCmdValid: true,
        steamCmdVersion: '1730000000',
        workshopPathWritable: true,
        workshopFreeBytes: 150000000000,
        metaPathWritable: true,
        metaFreeBytes: 80000000000,
        connectionSuccess: true,
        latencyMs: 142,
        logs: [
          '[2026-11-09T18:00:00.000Z] SteamCMD binary check: VALID',
          '[2026-11-09T18:00:00.100Z] Logged in OK',
        ],
        timestamp: '2026-11-09T18:00:00.200Z',
      };

      const parsed = steamDiagnosticsResultSchema.parse(diagData);
      expect(parsed.success).toBe(true);
      expect(parsed.latencyMs).toBe(142);
      expect(parsed.logs).toHaveLength(2);
      expect(parsed.workshopFreeBytes).toBe(150000000000);
    });

    it('accepts null free space when the volume could not be measured', () => {
      const parsed = steamDiagnosticsResultSchema.parse({
        success: true,
        steamCmdValid: true,
        workshopPathWritable: true,
        workshopFreeBytes: null,
        metaPathWritable: true,
        metaFreeBytes: null,
        connectionSuccess: true,
        logs: [],
        timestamp: '2026-11-09T18:00:00.200Z',
      });
      expect(parsed.workshopFreeBytes).toBeNull();
      expect(parsed.metaFreeBytes).toBeNull();
    });

    it.each([true, false, null])('accepts connectionSuccess %s', connectionSuccess => {
      const parsed = steamDiagnosticsResultSchema.parse({
        success: false,
        steamCmdValid: true,
        workshopPathWritable: true,
        workshopFreeBytes: null,
        metaPathWritable: true,
        metaFreeBytes: null,
        connectionSuccess,
        logs: [],
        timestamp: '2026-11-09T18:00:00.200Z',
      });
      expect(parsed.connectionSuccess).toBe(connectionSuccess);
    });

    it('keeps the storage thresholds ordered and the Steam Guard timeout at 90 seconds', () => {
      expect(STEAM_STORAGE_MIN_FREE_BYTES).toBeLessThan(STEAM_STORAGE_DANGER_FREE_BYTES);
      expect(STEAM_STORAGE_DANGER_FREE_BYTES).toBeLessThan(STEAM_STORAGE_WARNING_FREE_BYTES);
      expect(STEAM_GUARD_TIMEOUT_SECONDS).toBe(90);
    });

    it('rejects diagnostics missing required fields', () => {
      expect(() =>
        steamDiagnosticsResultSchema.parse({
          success: true,
          steamCmdValid: true,
        }),
      ).toThrow();
    });
  });

  describe('storageCapacitySchema & storageStatsSchema (REQ-13)', () => {
    it('parses valid non-negative byte quantities', () => {
      const valid = storageCapacitySchema.parse({
        totalBytes: 500000000000,
        freeBytes: 120000000000,
      });
      expect(valid.totalBytes).toBe(500000000000);
      expect(valid.freeBytes).toBe(120000000000);
    });

    it('rejects negative totalBytes or freeBytes', () => {
      expect(() =>
        storageCapacitySchema.parse({
          totalBytes: -1,
          freeBytes: 100,
        }),
      ).toThrow();

      expect(() =>
        storageCapacitySchema.parse({
          totalBytes: 100,
          freeBytes: -50,
        }),
      ).toThrow();
    });

    it('validates storageStatsSchema with optional workshop and meta partitions', () => {
      const empty = storageStatsSchema.parse({});
      expect(empty.workshop).toBeUndefined();
      expect(empty.meta).toBeUndefined();

      const populated = storageStatsSchema.parse({
        workshop: { totalBytes: 1000, freeBytes: 500 },
      });
      expect(populated.workshop?.totalBytes).toBe(1000);
      expect(populated.meta).toBeUndefined();
    });
  });
});

describe('steam contract wire dates (R-DATE-1)', () => {
  const ISO = '2026-11-09T18:00:00.000Z';
  const settings = {
    id: 'default',
    steamCmdPath: '/opt/steamcmd/steamcmd.sh',
    steamWorkshopPath: '/opt/dayz/steamapps/workshop',
    steamMetaPath: '/opt/dayz/steamapps',
    authMode: 'anonymous' as const,
    steamUsername: null,
    hasPassword: false,
    gameServerAppId: 223350,
    workshopAppId: 221100,
    branch: 'public',
    hasBranchPassword: false,
    hasSteamWebApiKey: false,
    sessionStatus: 'UNAUTHENTICATED' as const,
    createdAt: ISO,
    updatedAt: ISO,
  };
  const diagnostics = {
    success: true,
    steamCmdValid: true,
    workshopPathWritable: true,
    workshopFreeBytes: 1,
    metaPathWritable: true,
    metaFreeBytes: 1,
    connectionSuccess: true,
    logs: [],
    timestamp: ISO,
  };
  const rejected: [string, unknown][] = [
    ['a Date object', new Date(ISO)],
    ['an epoch number', 1731175200000],
    ['a non-ISO string', 'yesterday'],
  ];

  describe.each(['createdAt', 'updatedAt'])('steamSettingsSchema.%s', field => {
    it('accepts an ISO string', () => {
      expect(steamSettingsSchema.safeParse({ ...settings, [field]: ISO }).success).toBe(true);
    });

    it.each(rejected)('rejects %s', (_name, value) => {
      expect(steamSettingsSchema.safeParse({ ...settings, [field]: value }).success).toBe(false);
    });
  });

  describe('steamDiagnosticsResultSchema.timestamp', () => {
    it('accepts an ISO string', () => {
      expect(steamDiagnosticsResultSchema.safeParse(diagnostics).success).toBe(true);
    });

    it.each(rejected)('rejects %s', (_name, value) => {
      expect(
        steamDiagnosticsResultSchema.safeParse({ ...diagnostics, timestamp: value }).success,
      ).toBe(false);
    });
  });
});
