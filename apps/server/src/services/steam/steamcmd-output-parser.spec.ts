import { describe, expect, it } from 'vitest';

import {
  parseAppInfoBuildId,
  parseAppManifestAcf,
  parseSteamCmdProgressLine,
} from './steamcmd-output-parser';

describe('steamcmd-output-parser', () => {
  it.each([
    ['without the bytes part', 'Success. Downloaded item 42 to "/w/42"'],
    [
      'with a byte count too large to be a safe integer',
      'Success. Downloaded item 42 to "/w/42" (9007199254740993 bytes)',
    ],
    ['with a non-numeric byte count', 'Success. Downloaded item 42 to "/w/42" (many bytes)'],
  ])('gives a Workshop success line %s no bytes', (_name, line) => {
    expect(parseSteamCmdProgressLine(line)).toEqual({ kind: 'workshop_success', workshopId: '42' });
  });

  it('captures the bytes of a Workshop success line whose path has parentheses', () => {
    expect(
      parseSteamCmdProgressLine('Success. Downloaded item 42 to "/w (x86)/42" (2048 bytes)'),
    ).toEqual({ kind: 'workshop_success', workshopId: '42', bytes: 2048 });
  });

  it('parses Workshop download start, success, and failure lines', () => {
    expect(parseSteamCmdProgressLine('Downloading item 1559212036 ...')).toEqual({
      kind: 'workshop_start',
      workshopId: '1559212036',
    });

    expect(
      parseSteamCmdProgressLine(
        'Success. Downloaded item 1559212036 to "D:\\workshop\\steamapps\\workshop\\content\\221100\\1559212036" (123456 bytes)',
      ),
    ).toEqual({
      kind: 'workshop_success',
      workshopId: '1559212036',
      bytes: 123456,
    });

    expect(parseSteamCmdProgressLine('ERROR! Download item 1559212036 failed (Timeout).')).toEqual({
      kind: 'workshop_error',
      workshopId: '1559212036',
      reason: 'Timeout',
    });
  });

  it('parses app_update progress, completion, and failure lines', () => {
    expect(
      parseSteamCmdProgressLine(
        'Update state (0x61) downloading, progress: 42.71 (4271000 / 10000000)',
      ),
    ).toEqual({
      kind: 'app_progress',
      phase: 'downloading',
      percent: 43,
    });

    expect(parseSteamCmdProgressLine("Success! App '223350' fully installed.")).toEqual({
      kind: 'app_success',
      appId: '223350',
    });

    expect(
      parseSteamCmdProgressLine("ERROR! Failed to install app '223350' (Disk write failure)"),
    ).toEqual({
      kind: 'app_error',
      appId: '223350',
      reason: 'Disk write failure',
    });
  });

  it.each([
    '',
    'Loading Steam API...OK',
    'Update state (0x61) downloading',
    'Downloading item abc ...',
  ])('returns null for a line that is not a progress line: %j', line => {
    expect(parseSteamCmdProgressLine(line)).toBeNull();
  });

  it('parses local appmanifest_<appId>.acf buildid and LastUpdated', () => {
    const acf = `
      "AppState"
      {
        "appid"        "223350"
        "buildid"      "16482910"
        "LastUpdated"  "1734739200"
      }
    `;
    const parsed = parseAppManifestAcf(acf);
    expect(parsed.buildId).toBe('16482910');
    expect(parsed.lastUpdated?.toISOString()).toBe('2024-12-21T00:00:00.000Z');
  });

  it('parses branch buildid from SteamCMD app_info_print VDF output', () => {
    const vdf = `
"223350"
{
  "depots"
  {
    "branches"
    {
      "public"
      {
        "buildid"    "16482999"
        "timeupdated" "1734739200"
      }
      "experimental"
      {
        "buildid"    "16500111"
      }
    }
  }
}
    `;
    expect(parseAppInfoBuildId(vdf, 'public')).toBe('16482999');
    expect(parseAppInfoBuildId(vdf, 'experimental')).toBe('16500111');
    expect(parseAppInfoBuildId(vdf, 'nonexistent')).toBeNull();
  });
});
