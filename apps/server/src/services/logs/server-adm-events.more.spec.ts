import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseAdmLine, readAdmEvents } from './server-adm-events';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-adm-more-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (content: string, name = 'DayZServer_x64.ADM') => {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

const META = '(id=uidA= pos=<1, 2, 3>)';

describe('parseAdmLine building and death events (AC-3)', () => {
  it.each([
    ['built', 'built Base wall on Fence with Hammer', 'build', 'Base wall on Fence with Hammer'],
    ['placed', 'placed Wooden Crate', 'place', 'Wooden Crate'],
    ['bled out', 'bled out', 'died', 'bled out'],
    ['died', 'died.', 'died', 'died'],
  ])('parses %s', (_name, action, type, subject) => {
    expect(parseAdmLine(`10:00:00 | Player "Alice" ${META} ${action}`, 7)).toMatchObject({
      type,
      subject,
      lineNumber: 7,
      timestamp: '10:00:00',
      player: { name: 'Alice', uid: 'uidA=', coords: { x: 1, y: 2, z: 3 } },
    });
  });

  it('parses a hit that carries an HP marker', () => {
    expect(
      parseAdmLine(
        `10:00:00 | Player "Alice" ${META} [HP: 80] hit by Zombie into Head(0) for 5 damage`,
        1,
      ),
    ).toMatchObject({ type: 'hit', subject: 'Zombie', zone: 'Head', damage: 5 });
  });

  it('keeps the player but drops coordinates that are not three numbers', () => {
    const event = parseAdmLine(
      '10:00:00 | Player "Alice" (id=uidA= pos=<1, 2>) committed suicide',
      1,
    );

    expect(event).toMatchObject({ type: 'suicide', player: { uid: 'uidA=', coords: null } });
  });

  it('parses a chat line that has no clock prefix', () => {
    expect(parseAdmLine('Chat("Alice"(id=uidA=)): hi', 1)).toMatchObject({
      type: 'chat',
      timestamp: null,
      message: 'hi',
    });
  });

  it('returns null for an unknown action, a player line without an id and plain noise', () => {
    expect(parseAdmLine(`10:00:00 | Player "Alice" ${META} waved`, 1)).toBeNull();
    expect(parseAdmLine('10:00:00 | Player "Alice" did something', 1)).toBeNull();
    expect(parseAdmLine('random noise', 1)).toBeNull();
  });
});

describe('readAdmEvents scanning (AC-3)', () => {
  it('returns nothing for an empty file', async () => {
    expect(await readAdmEvents({ filePath: path.join(dir, 'none.ADM'), fileSize: 0 })).toEqual({
      events: [],
      truncated: false,
      scannedBytes: 0,
    });
  });

  it('numbers lines exactly when lines straddle tiny chunks, with and without a final newline', async () => {
    const lines = [
      '10:00:01 | Player "Alice" is connected (id=uidA=)',
      'noise line',
      '10:00:03 | Chat("Alice"(id=uidA=)): hello there',
    ];
    for (const ending of ['\n', '']) {
      const { filePath, fileSize } = writeFile(lines.join('\n') + ending);

      const result = await readAdmEvents({ filePath, fileSize, chunkBytes: 16 });

      expect(result.events.map(e => [e.type, e.lineNumber])).toEqual([
        ['chat', 3],
        ['connect', 1],
      ]);
      expect(result.truncated).toBe(false);
    }
  });

  it('strips a byte order mark from the first line', async () => {
    const { filePath, fileSize } = writeFile(
      '﻿10:00:01 | Player "Alice" is connected (id=uidA=)\n',
    );

    const result = await readAdmEvents({ filePath, fileSize });

    expect(result.events[0]).toMatchObject({ type: 'connect', timestamp: '10:00:01' });
  });

  it('filters by the other player name and uid, ignoring case', async () => {
    const { filePath, fileSize } = writeFile(
      [
        `10:00:00 | Player "Alice" ${META} hit by Player "Bobby" (id=uidB= pos=<4, 5, 6>) with AKM`,
        `10:00:01 | Player "Carol" (id=uidC= pos=<1, 1, 1>) committed suicide`,
      ].join('\n'),
    );
    const types = ['hit', 'suicide'] as const;

    const byName = await readAdmEvents({ filePath, fileSize, types, player: 'BOBBY' });
    const byUid = await readAdmEvents({ filePath, fileSize, types, player: 'uidb' });
    const nobody = await readAdmEvents({ filePath, fileSize, types, player: 'zed' });

    expect(byName.events.map(e => e.type)).toEqual(['hit']);
    expect(byUid.events.map(e => e.type)).toEqual(['hit']);
    expect(nobody.events).toEqual([]);
  });

  it('stops at once and reports truncated when the request is aborted', async () => {
    const { filePath, fileSize } = writeFile('10:00:01 | Player "Alice" is connected (id=uidA=)\n');

    const result = await readAdmEvents({ filePath, fileSize, signal: AbortSignal.abort() });

    expect(result).toMatchObject({ events: [], truncated: true });
  });

  it('reports truncated when the time budget is spent', async () => {
    const { filePath, fileSize } = writeFile('10:00:01 | Player "Alice" is connected (id=uidA=)\n');

    const result = await readAdmEvents({ filePath, fileSize, maxDurationMs: -1 });

    expect(result.truncated).toBe(true);
  });
});
