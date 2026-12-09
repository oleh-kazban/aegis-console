import type { SteamSettings } from '@aegis/database';

import type { SignInResult } from './steamcmd-signin';

export function buildProbeArgs(settings: SteamSettings, hasPassword: boolean): string[] {
  const args: string[] = ['+@ShutdownOnFailedCommand', '1'];
  if (!hasPassword) {
    args.push('+@NoPromptForPassword', '1');
  }
  if (settings.authMode !== 'account' || !settings.steamUsername) {
    args.push('+login', 'anonymous', '+quit');
  } else {
    args.push('+login', settings.steamUsername, '+quit');
  }
  return args;
}

export function describeFailure(result: SignInResult): string {
  if (result.failure === 'STEAM_LOGIN_FAILED') {
    return `Sign-in failed: STEAM_LOGIN_FAILED (${result.reason ?? ''})`;
  }
  return `Sign-in failed: ${result.failure}`;
}

export function parseSteamCmdVersion(output: string): string | undefined {
  const match =
    output.match(/Steam Console Client \(c\) Valve Corporation - build (\d+)/i) ||
    output.match(/SteamCMD version\s+([^\r\n]+)/i);
  return match?.[1];
}

export function isProbeConnected(result: SignInResult): boolean {
  return (
    result.output.includes('Waiting for user info...OK') ||
    result.output.includes('Logged in OK') ||
    result.output.includes('Connecting anonymously to Steam Public...OK') ||
    result.code === 0
  );
}
