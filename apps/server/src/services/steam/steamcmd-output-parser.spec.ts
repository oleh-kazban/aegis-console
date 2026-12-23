import { describe, expect, it } from 'vitest';

import {
  parseAppInfoBuildId,
  parseAppManifestAcf,
  parseSteamCmdProgressLine,
  parseSteamCmdProgressLines,
} from './steamcmd-output-parser';

describe('parseSteamCmdProgressLines', () => {
  it('returns the start and the success found in one line, in order', () => {
    expect(
      parseSteamCmdProgressLines(
        'Downloading item 1 ...Success. Downloaded item 1 to "x" (5 bytes)',
      ),
    ).toEqual([
      { kind: 'workshop_start', workshopId: '1' },
      { kind: 'workshop_success', workshopId: '1', bytes: 5 },
    ]);
  });

  it('returns two starts in order', () => {
    expect(parseSteamCmdProgressLines('Downloading item 1 ...Downloading item 2 ...')).toEqual([
      { kind: 'workshop_start', workshopId: '1' },
      { kind: 'workshop_start', workshopId: '2' },
    ]);
  });

  it('returns a workshop error and a following start in order', () => {
    expect(
      parseSteamCmdProgressLines('ERROR! Download item 1 failed (Timeout).Downloading item 2 ...'),
    ).toEqual([
      { kind: 'workshop_error', workshopId: '1', reason: 'Timeout' },
      { kind: 'workshop_start', workshopId: '2' },
    ]);
  });

  it('captures bytes only for the success that carries them', () => {
    expect(
      parseSteamCmdProgressLines(
        'Success. Downloaded item 1 to "x"\rSuccess. Downloaded item 2 to "y" (7 bytes)',
      ),
    ).toEqual([
      { kind: 'workshop_success', workshopId: '1' },
      { kind: 'workshop_success', workshopId: '2', bytes: 7 },
    ]);
  });

  it('gives each success in one line without a break its own bytes', () => {
    expect(
      parseSteamCmdProgressLines(
        'Success. Downloaded item 1 to "x" (5 bytes) Success. Downloaded item 2 to "y" (9 bytes)',
      ),
    ).toEqual([
      { kind: 'workshop_success', workshopId: '1', bytes: 5 },
      { kind: 'workshop_success', workshopId: '2', bytes: 9 },
    ]);
  });

  it('does not give the bytes of the second success to the first', () => {
    expect(
      parseSteamCmdProgressLines(
        'Success. Downloaded item 1 to "x" Success. Downloaded item 2 to "y" (9 bytes)',
      ),
    ).toEqual([
      { kind: 'workshop_success', workshopId: '1' },
      { kind: 'workshop_success', workshopId: '2', bytes: 9 },
    ]);
  });

  it('does not give the bytes of the first success to the second', () => {
    expect(
      parseSteamCmdProgressLines(
        'Success. Downloaded item 1 to "x" (5 bytes) Success. Downloaded item 2 to "y"',
      ),
    ).toEqual([
      { kind: 'workshop_success', workshopId: '1', bytes: 5 },
      { kind: 'workshop_success', workshopId: '2' },
    ]);
  });

  it.each([
    ['an ERROR! boundary', 'ERROR! Download item 2 failed (Timeout). (9 bytes)'],
    ['a Downloading item boundary', 'Downloading item 2 ... (9 bytes)'],
  ])('stops the segment at %s so later bytes never attach to the earlier success', (_n, tail) => {
    const events = parseSteamCmdProgressLines(`Success. Downloaded item 1 to "x" ${tail}`);

    expect(events[0]).toEqual({ kind: 'workshop_success', workshopId: '1' });
  });

  it.each([
    [
      'app_progress',
      'Update state (0x61) downloading, progress: 50.00 (1 / 2)',
      { kind: 'app_progress', phase: 'downloading', percent: 50 },
    ],
    [
      'app_success',
      "Success! App '223350' fully installed.",
      { kind: 'app_success', appId: '223350' },
    ],
    [
      'app_error',
      "ERROR! Failed to install app '223350' (No subscription)",
      { kind: 'app_error', appId: '223350', reason: 'No subscription' },
    ],
  ])('returns one %s event for a non-workshop line', (_name, line, event) => {
    expect(parseSteamCmdProgressLines(line)).toEqual([event]);
  });

  it('returns an empty array for a line with no events', () => {
    expect(parseSteamCmdProgressLines('Loading Steam API...OK')).toEqual([]);
  });
});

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
