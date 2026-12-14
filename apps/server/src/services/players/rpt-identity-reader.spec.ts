import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { CAN_LINK_FILES } from '../../routes/__fixtures__/players-harness';

import {
  ALICE_GUID,
  connectLine,
  rptName,
  STEAM_ALICE,
  STEAM_BOB,
  STEAM_CARA,
} from './__fixtures__/rpt';
import {
  append,
  at,
  DAY,
  FILE,
  installDir,
  line,
  names,
  NOW,
  profileDir,
  reader,
  roster,
  server,
  stored,
  useRptReaderHarness,
  warn,
  write,
} from './__fixtures__/rpt-reader-harness';
import { parseConnectLine, rptStartTime } from './rpt-identity-reader';

useRptReaderHarness();

describe('parseConnectLine', () => {
  it.each([
    connectLine('10:00:01.123', 'Alice', STEAM_ALICE),
    ` ${connectLine('9:00:01', 'Alice', STEAM_ALICE)}\r`,
  ])('reads the name and Steam64 of %j', text => {
    expect(parseConnectLine(text)).toEqual({ name: 'Alice', steam64: STEAM_ALICE });
  });

  it('takes the ID at the end of the line, not one written inside the name', () => {
    const name = `x" (steamID=${STEAM_BOB} pos=<0, 0, 0>) is connected`;

    expect(parseConnectLine(connectLine('10:00:01', name, STEAM_ALICE))).toEqual({
      name,
      steam64: STEAM_ALICE,
    });
  });

  it.each([
    ['text before the timestamp', `x ${connectLine('10:00:01', 'A', STEAM_ALICE)}`],
    ['text after the end', `${connectLine('10:00:01', 'A', STEAM_ALICE)} now`],
    ['another message quoting it', `10:00:01 Chat: ${connectLine('10:00:02', 'A', STEAM_ALICE)}`],
    ['no timestamp', `Player "A" (steamID=${STEAM_ALICE} pos=<1>) is connected`],
    ['a 16-digit ID', connectLine('10:00:01', 'A', STEAM_ALICE.slice(1))],
    ['a line over 512 characters', connectLine('10:00:01', 'n'.repeat(500), STEAM_ALICE)],
    ['another line', '10:00:01 Player "A" (id=abc) is connected'],
  ])('ignores %s', (_label, text) => {
    expect(parseConnectLine(text)).toBeNull();
  });
});

describe('rptStartTime', () => {
  it('reads the local start time of an RPT file name', () => {
    expect(rptStartTime(FILE)).toEqual(at(10, 10));
  });

  it.each(['server_console.log', 'DayZServer_x64_2026-12-10_10-00-00.ADM', 'crash.RPT'])(
    'is null for %s',
    name => {
      expect(rptStartTime(name)).toBeNull();
    },
  );
});

describe('RptIdentityReader', () => {
  it('records the player with the date and time of the line and no IP', async () => {
    write(FILE, line('10:05:30.500'));

    await reader().scan(server);

    expect(roster.list('a')).toEqual([
      expect.objectContaining({
        guid: ALICE_GUID,
        name: 'Alice',
        steam64: STEAM_ALICE,
        ip: null,
        lastSeenAt: at(10, 10, 5, 30),
      }),
    ]);
  });

  it('counts days across midnight from every timed line', async () => {
    write(
      rptName('2026-12-09_23-59-00'),
      `23:59:10 something\n${line('0:00:05', 'Alice')}23:00:00 later\n` +
        line('1:00:00', 'Bob', STEAM_BOB),
    );

    await reader().scan(server);

    expect(stored()).toMatchObject([
      { name: 'Alice', lastSeenAt: at(10, 0, 0, 5) },
      { name: 'Bob', lastSeenAt: at(11, 1) },
    ]);
  });

  it('reads nothing from other files', async () => {
    write('server_console.log', line('10:00:01'));
    write('crash.RPT', line('10:00:01'));
    fs.mkdirSync(path.join(profileDir, rptName('2026-12-11_10-00-00')));

    await reader().scan(server);

    expect(stored()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.skipIf(!CAN_LINK_FILES)('never follows a symlink named like an RPT file', async () => {
    const outside = path.join(installDir, 'outside.txt');
    fs.writeFileSync(outside, line('10:00:01'));
    fs.symlinkSync(outside, path.join(profileDir, FILE), 'file');

    await reader().scan(server);

    expect(stored()).toEqual([]);
  });

  it('skips a file not changed for more than 90 days', async () => {
    write(FILE, line('10:00:01'), NOW - 90 * DAY - 1000);

    await reader().scan(server);

    expect(stored()).toEqual([]);
  });

  it('drops sightings older than 90 days from a file that is still written', async () => {
    write(rptName('2026-08-01_10-00-00'), line('10:00:01'));

    await reader().scan(server);

    expect(stored()).toEqual([]);
  });

  it('reads each line once, across restarts', async () => {
    const file = write(FILE, line('10:00:01'));
    await reader().scan(server);
    roster.prune(new Date(NOW));

    await reader().scan(server);
    expect(stored()).toEqual([]);

    append(file, line('10:00:02', 'Bob', STEAM_BOB));
    await reader().scan(server);
    expect(names()).toEqual(['Bob']);
  });

  it('waits for the newline of a partly written line', async () => {
    const file = write(FILE, `10:00:00 start\n${connectLine('10:00:01', 'Alice', STEAM_ALICE)}`);
    await reader().scan(server);
    expect(stored()).toEqual([]);

    append(file, '\n');
    await reader().scan(server);

    expect(names()).toEqual(['Alice']);
  });

  it('loses no line across a log rotation', async () => {
    const file = write(FILE, line('10:00:01'));
    await reader().scan(server);

    append(file, line('10:00:02', 'Bob', STEAM_BOB));
    write(rptName('2026-12-11_10-00-00'), line('10:00:01', 'Cara', STEAM_CARA));
    await reader().scan(server);

    expect(names()).toEqual(['Alice', 'Bob', 'Cara']);
  });

  it('never replaces a newer nickname with one from an older file', async () => {
    write(rptName('2026-12-11_10-00-00'), line('10:00:01', 'New Name'));
    await reader().scan(server);

    write(FILE, line('10:00:01', 'Old Name'));
    await reader().scan(server);

    expect(stored()).toMatchObject([{ name: 'New Name', lastSeenAt: at(11, 10, 0, 1) }]);
  });

  it('starts over when a file became shorter', async () => {
    write(FILE, `${'10:00:00 padding\n'.repeat(20)}${line('10:00:01')}`);
    await reader().scan(server);

    write(FILE, line('10:00:02', 'Bob', STEAM_BOB));
    await reader().scan(server);

    expect(names()).toContain('Bob');
  });

  it('forgets the position in a file that is gone', async () => {
    const file = write(FILE, line('10:00:01'));
    await reader().scan(server);
    fs.rmSync(file);
    await reader().scan(server);
    roster.prune(new Date(NOW));

    write(FILE, line('10:00:01'));
    await reader().scan(server);

    expect(names()).toEqual(['Alice']);
  });

  it('reads a file larger than one chunk and skips a chunk without a newline', async () => {
    write(
      FILE,
      line('10:00:01') +
        `10:00:02 ${'x'.repeat(700)}\n` +
        '10:00:03 filler\n'.repeat(30) +
        line('10:00:04', 'Bob', STEAM_BOB),
    );

    await reader(200).scan(server);

    expect(names()).toEqual(['Alice', 'Bob']);
  });

  it('stops between chunks and reads nothing afterwards', async () => {
    write(FILE, line('10:00:01') + line('10:00:02', 'Bob', STEAM_BOB));
    write(rptName('2026-12-11_10-00-00'), line('10:00:01', 'Cara', STEAM_CARA));
    const stopping = reader(150);
    const record = roster.record.bind(roster);
    vi.spyOn(roster, 'record').mockImplementationOnce((id, sightings) => {
      stopping.stop();
      record(id, sightings);
    });

    await stopping.scan(server);
    await stopping.scan(server);

    expect(names()).toEqual(['Alice']);
  });

  it('does not move past lines it could not store', async () => {
    write(FILE, line('10:00:01'));
    const scanner = reader();
    vi.spyOn(roster, 'record').mockImplementationOnce(() => {
      throw new Error('database is locked');
    });

    await scanner.scan(server);
    expect(warn).toHaveBeenCalledTimes(1);
    await scanner.scan(server);

    expect(names()).toEqual(['Alice']);
  });

  it('records nothing, without a warning, when there is no profile folder', async () => {
    fs.rmSync(profileDir, { recursive: true });

    await reader().scan(server);

    expect(warn).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it('logs a repeating failure once, with the server and an error code only', async () => {
    const scanner = reader();
    const broken = { ...server, installPath: path.join(installDir, 'missing') };

    await scanner.scan(broken);
    await scanner.scan(broken);

    expect(warn.mock.calls).toEqual([
      [{ serverId: 'a', reason: 'CONFIG_PATH_INVALID' }, expect.any(String)],
    ]);

    await scanner.scan(server);
    await scanner.scan(broken);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
