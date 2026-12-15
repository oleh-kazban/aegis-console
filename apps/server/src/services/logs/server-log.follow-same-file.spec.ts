import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ServerLogLinesEventDto, ServerLogRotatedEventDto } from '@aegis/api-contracts';

import { findNewestLogFile, LogFollower } from './server-log';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-follow-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('LogFollower rotation check (AC-1)', () => {
  it('keeps following the same file and emits no rotation while it is still the newest', async () => {
    const name = 'DayZServer_x64_1.RPT';
    const file = path.join(dir, name);
    fs.writeFileSync(file, 'boot\n');
    const lines: ServerLogLinesEventDto[] = [];
    const rotated: ServerLogRotatedEventDto[] = [];
    const follow = new LogFollower({
      file: { name, path: file },
      from: 5,
      resolve: () => findNewestLogFile(dir),
      onLines: event => lines.push(event),
      onRotated: event => rotated.push(event),
      rotationCheckTicks: 1,
    });

    fs.appendFileSync(file, 'next\n');
    await follow.tick();

    expect(rotated).toEqual([]);
    expect(lines).toEqual([{ file: name, lines: ['next'], offset: 10 }]);
  });

  it('keeps following when no newest file can be resolved at the rotation check', async () => {
    const name = 'DayZServer_x64_1.RPT';
    const file = path.join(dir, name);
    fs.writeFileSync(file, 'boot\n');
    const rotated: ServerLogRotatedEventDto[] = [];
    const follow = new LogFollower({
      file: { name, path: file },
      from: 5,
      resolve: () => Promise.resolve(null),
      onLines: () => undefined,
      onRotated: event => rotated.push(event),
      rotationCheckTicks: 1,
    });

    await follow.tick();

    expect(rotated).toEqual([]);
  });
});
