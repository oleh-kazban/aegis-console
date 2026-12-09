import { describe, expect, it } from 'vitest';

import type { SteamSettings } from '@aegis/database';

import {
  buildProbeArgs,
  describeFailure,
  isProbeConnected,
  parseSteamCmdVersion,
} from './steam-probe';
import type { SignInResult } from './steamcmd-signin';

const settings = (over: Partial<SteamSettings>): SteamSettings =>
  ({ authMode: 'account', steamUsername: 'bob', ...over }) as SteamSettings;

const result = (over: Partial<SignInResult>): SignInResult =>
  ({ output: '', code: 1, ...over }) as SignInResult;

describe('steam probe helpers', () => {
  it('logs in as the account user and adds no-prompt only without a password', () => {
    expect(buildProbeArgs(settings({}), true)).toEqual([
      '+@ShutdownOnFailedCommand',
      '1',
      '+login',
      'bob',
      '+quit',
    ]);
    expect(buildProbeArgs(settings({}), false)).toEqual([
      '+@ShutdownOnFailedCommand',
      '1',
      '+@NoPromptForPassword',
      '1',
      '+login',
      'bob',
      '+quit',
    ]);
  });

  it('logs in anonymously for anonymous mode or a missing username', () => {
    const anon = ['+login', 'anonymous', '+quit'];
    expect(buildProbeArgs(settings({ authMode: 'anonymous' }), true).slice(2)).toEqual(anon);
    expect(buildProbeArgs(settings({ steamUsername: '' }), true).slice(2)).toEqual(anon);
  });

  it('describes a login failure with its reason, other failures by code', () => {
    expect(describeFailure(result({ failure: 'STEAM_LOGIN_FAILED', reason: 'bad' } as never))).toBe(
      'Sign-in failed: STEAM_LOGIN_FAILED (bad)',
    );
    expect(describeFailure(result({ failure: 'STEAM_LOGIN_FAILED' } as never))).toBe(
      'Sign-in failed: STEAM_LOGIN_FAILED ()',
    );
    expect(describeFailure(result({ failure: 'STEAM_TIMEOUT' } as never))).toBe(
      'Sign-in failed: STEAM_TIMEOUT',
    );
  });

  it('parses the SteamCMD build or version, else undefined', () => {
    expect(parseSteamCmdVersion('Steam Console Client (c) Valve Corporation - build 1234')).toBe(
      '1234',
    );
    expect(parseSteamCmdVersion('SteamCMD version 9.9\r\nx')).toBe('9.9');
    expect(parseSteamCmdVersion('nothing')).toBeUndefined();
  });

  it('is connected on a known success line or exit code 0 only', () => {
    for (const line of [
      'Waiting for user info...OK',
      'Logged in OK',
      'Connecting anonymously to Steam Public...OK',
    ]) {
      expect(isProbeConnected(result({ output: line }))).toBe(true);
    }
    expect(isProbeConnected(result({ code: 0 }))).toBe(true);
    expect(isProbeConnected(result({ code: 1, output: 'fail' }))).toBe(false);
  });
});
