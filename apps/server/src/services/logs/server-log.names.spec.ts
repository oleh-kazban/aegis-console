import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  findNewestLogFile,
  isPlainLogFileName,
  listLogFiles,
  LOG_KIND_CONFIG,
  resolveLogFileInDir,
} from './server-log';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-names-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('isPlainLogFileName hardening (AC-4)', () => {
  it('rejects a colon, which would open an alternate data stream on Windows', () => {
    expect(isPlainLogFileName('server.RPT:stream')).toBe(false);
    expect(isPlainLogFileName('C:server.RPT')).toBe(false);
  });

  it.each([
    'CON.RPT',
    'con.rpt',
    'PRN.RPT',
    'AUX.RPT',
    'NUL.RPT',
    'COM1.RPT',
    'com9.rpt',
    'LPT1.RPT',
    'lpt9.rpt',
  ])('rejects the Windows device name %s', name => {
    expect(isPlainLogFileName(name)).toBe(false);
  });

  it('rejects device names with the other log kinds too', () => {
    expect(isPlainLogFileName('crash.log', LOG_KIND_CONFIG.crash.pattern)).toBe(true);
    expect(isPlainLogFileName('NUL.ADM', LOG_KIND_CONFIG.adm.pattern)).toBe(false);
  });

  it('accepts names that only start like a device name', () => {
    expect(isPlainLogFileName('console.RPT')).toBe(true);
    expect(isPlainLogFileName('com10.RPT')).toBe(true);
    expect(isPlainLogFileName('DayZServer_x64.RPT')).toBe(true);
  });
});

describe('symbolic links are never log files (AC-4)', () => {
  const makeLink = (target: string, link: string): boolean => {
    try {
      fs.symlinkSync(target, link, 'file');
      return true;
    } catch (error) {
      // Windows needs a privilege for symbolic links; without it there is nothing to test.
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return false;
      throw error;
    }
  };

  it('never lists, resolves or follows a link named *.RPT', async ctx => {
    const outside = path.join(dir, 'secret.txt');
    fs.writeFileSync(outside, 'secret\n');
    fs.writeFileSync(path.join(dir, 'real.RPT'), 'ok\n');
    if (!makeLink(outside, path.join(dir, 'link.RPT'))) {
      ctx.skip();
      return;
    }

    const files = await listLogFiles(dir);
    const resolved = await resolveLogFileInDir(dir, 'link.RPT', 'rpt');
    const newest = await findNewestLogFile(dir);

    expect(files.map(f => f.name)).toEqual(['real.RPT']);
    expect(resolved).toEqual({ ok: false, reason: 'not_found' });
    expect(newest?.name).toBe('real.RPT');
  });

  it('treats a directory named *.RPT as no log file', async () => {
    fs.mkdirSync(path.join(dir, 'folder.RPT'));

    expect(await listLogFiles(dir)).toEqual([]);
    expect(await resolveLogFileInDir(dir, 'folder.RPT', 'rpt')).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('never lists or reads a junction named *.RPT', async () => {
    const target = path.join(dir, 'target-folder');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'inner.RPT'), 'x\n');
    fs.symlinkSync(target, path.join(dir, 'junction.RPT'), 'junction');

    expect((await listLogFiles(dir)).map(f => f.name)).toEqual([]);
    expect(await resolveLogFileInDir(dir, 'junction.RPT', 'rpt')).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});
