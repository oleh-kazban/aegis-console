import { appendFile, mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server } from '@aegis/database';

import { createInitSequenceCheck, hasCleanShutdown } from './server-readiness';

const STARTED_AT = new Date('2026-12-26T10:00:00Z');
const HIVE_SCRIPT = 'void main()\n{\n\tHive ce = CreateHive();\n\tce.InitOffline();\n}\n';
const LINE = ' 0:02:23.333 [CE][Hive] :: Init sequence finished.';
const header = (port: number) =>
  `== DayZServer_x64.exe -config=serverDZ.cfg -port=${port} -profiles=profiles\n`;

describe('createInitSequenceCheck (DSM-00365)', () => {
  let dir: string;
  let outside: string;
  let initPath: string;
  let profiles: string;
  let rpt: string;
  const onError = vi.fn();

  const server = (values: Partial<Server> = {}) =>
    ({
      installPath: dir,
      profilePath: 'profiles',
      missionPath: 'mpmissions/test.map',
      gamePort: 2302,
      processStartedAt: STARTED_AT,
      ...values,
    }) as Server;
  const check = (values: Partial<Server> = {}) => createInitSequenceCheck(server(values), onError);

  beforeEach(async () => {
    onError.mockClear();
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-init-'));
    outside = await mkdtemp(path.join(tmpdir(), 'aegis-outside-'));
    profiles = path.join(dir, 'profiles');
    initPath = path.join(dir, 'mpmissions', 'test.map', 'init.c');
    rpt = path.join(profiles, 'DayZServer_x64_b.RPT');
    await mkdir(path.dirname(initPath), { recursive: true });
    await mkdir(profiles);
    await writeFile(initPath, HIVE_SCRIPT);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  describe('mission with a hive', () => {
    it('is not ready until this run has an RPT with the finished line', async () => {
      const ready = check();
      expect(await ready()).toBe(false);

      await writeFile(rpt, header(2302));
      expect(await ready()).toBe(false);

      await appendFile(rpt, `${LINE}\n`);
      expect(await ready()).toBe(true);
    });

    it('is not ready while the profiles folder does not exist', async () => {
      await rm(profiles, { recursive: true });

      expect(await check()()).toBe(false);
      expect(onError).not.toHaveBeenCalled();
    });

    it('finds a bare mission name under mpmissions', async () => {
      await writeFile(rpt, header(2302));

      expect(await check({ missionPath: 'test.map' })()).toBe(false);
    });

    it('sees the line written in two pieces', async () => {
      await writeFile(rpt, header(2302) + LINE.slice(0, 30));
      const ready = check();
      expect(await ready()).toBe(false);

      await appendFile(rpt, `${LINE.slice(30)}\n`);

      expect(await ready()).toBe(true);
    });

    it('sees the line that straddles the 64 KiB read boundary', async () => {
      const start = header(2302);
      const filler = 'x'.repeat(64 * 1024 - 20 - start.length - 1);
      await writeFile(rpt, `${start}${filler}\n${LINE}\n`);

      expect(await check()()).toBe(true);
    });

    it('sees the line after several chunks and a line longer than a chunk', async () => {
      await writeFile(rpt, `${header(2302)}${'y'.repeat(200 * 1024)}\n${LINE}\n`);

      expect(await check()()).toBe(true);
    });

    // DayZ pads a short millisecond value with spaces.
    it.each(['22:56:19.80  ', '22:56:19.8   '])(
      'sees the finished line after the padded timestamp "%s" with CRLF endings',
      async time => {
        await writeFile(
          rpt,
          `${header(2302).trimEnd()}\r\n${time}[CE][Hive] :: Init sequence finished.\r\n`,
        );

        expect(await check()()).toBe(true);
      },
    );

    it('does not count chat quoting the text', async () => {
      await writeFile(
        rpt,
        `${header(2302)} 0:03:00.000 Chat("Bob"): [CE][Hive] :: Init sequence finished.\n`,
      );

      expect(await check()()).toBe(false);
    });

    it('does not count an RPT last written before the run started', async () => {
      await writeFile(rpt, `${header(2302)}${LINE}\n`);
      const before = new Date(STARTED_AT.getTime() - 1_000);
      await utimes(rpt, before, before);

      expect(await check()()).toBe(false);
    });

    it.each([2402, 23020])(
      'does not count the newer RPT of a server on port %i in a shared profiles folder',
      async port => {
        const other = path.join(profiles, 'DayZServer_x64_c.RPT');
        await writeFile(rpt, header(2302));
        await writeFile(other, `${header(port)}${LINE}\n`);
        const later = new Date(Date.now() + 60_000);
        await utimes(other, later, later);
        const ready = check();
        expect(await ready()).toBe(false);

        await appendFile(rpt, `${LINE}\n`);

        expect(await ready()).toBe(true);
      },
    );

    it('waits for the RPT header to name the port', async () => {
      await writeFile(rpt, '');
      const ready = check();
      expect(await ready()).toBe(false);

      await appendFile(rpt, `${header(2302)}${LINE}\n`);

      expect(await ready()).toBe(true);
    });
  });

  describe('unreadable or untrusted files', () => {
    it('stays not ready and reports once when the RPT can no longer be read', async () => {
      await writeFile(rpt, header(2302));
      const ready = check();
      expect(await ready()).toBe(false);
      await rm(rpt);
      await mkdir(rpt);

      expect(await ready()).toBe(false);
      expect(await ready()).toBe(false);

      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('does not follow a profiles folder linked outside the install folder', async () => {
      await writeFile(path.join(outside, 'DayZServer_x64_b.RPT'), `${header(2302)}${LINE}\n`);
      await rm(profiles, { recursive: true });
      await symlink(outside, profiles, 'junction');

      expect(await check()()).toBe(false);
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  describe('falls back to the query answer alone', () => {
    it.each([
      ['has no CreateHive call', 'void main() { }\n'],
      ['has the call in a line comment', 'void main() {\n// CreateHive();\n}\n'],
      ['has the call in a block comment', 'void main() {\n/*\n CreateHive();\n*/\n}\n'],
      ['has the call in an unterminated block comment', 'void main() {}\n/* CreateHive();\n'],
      ['is over 1 MiB', `${HIVE_SCRIPT}//${'z'.repeat(1024 * 1024)}`],
    ])('when init.c %s', async (_case, script) => {
      await writeFile(initPath, script);

      expect(await check()()).toBe(true);
    });

    it('when init.c is missing', async () => {
      await rm(initPath);

      expect(await check()()).toBe(true);
    });

    it('when init.c is not a file', async () => {
      await rm(initPath);
      await mkdir(initPath);

      expect(await check()()).toBe(true);
    });

    it('when the install folder does not exist', async () => {
      expect(await check({ installPath: path.join(dir, 'nope') })()).toBe(true);
    });

    it('when the mission folder links outside the install folder', async () => {
      await writeFile(path.join(outside, 'init.c'), HIVE_SCRIPT);
      await rm(path.dirname(initPath), { recursive: true });
      await symlink(outside, path.dirname(initPath), 'junction');

      expect(await check()()).toBe(true);
    });

    it('when the run has no recorded start time', async () => {
      expect(await check({ processStartedAt: null })()).toBe(true);
    });
  });
});

describe('hasCleanShutdown without a run (DSM-00421)', () => {
  it('is false for a server whose process start time is unknown', async () => {
    expect(await hasCleanShutdown({ processStartedAt: null } as Server)).toBe(false);
  });
});
