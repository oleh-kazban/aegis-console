import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseAdmLine, readAdmEvents } from './server-adm-events';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-adm-events-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (name: string, content: string) => {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

describe('parseAdmLine (Tier 2)', () => {
  it.each([
    ['is connected', 'connect'],
    ['has been disconnected', 'disconnect'],
  ])('reads uid and coords from a line where the id block precedes "%s"', (action, type) => {
    expect(parseAdmLine(`10:00:00 | Player "A" (id=a= pos=<1, 2, 3>) ${action}`, 1)).toMatchObject({
      type,
      player: { name: 'A', uid: 'a=', coords: { x: 1, y: 2, z: 3 } },
    });
  });

  it('ignores an "is connecting" line', () => {
    expect(parseAdmLine('10:00:00 | Player "A"(id=a=) is connecting', 1)).toBeNull();
    expect(parseAdmLine('10:00:00 | Player "A" (id=a=) is connecting', 1)).toBeNull();
  });

  it('parses connect, disconnect, chat, and position heartbeat lines', () => {
    expect(parseAdmLine('19:42:11 | Player "Alice" is connected (id=uidAlice=)', 1)).toMatchObject({
      type: 'connect',
      timestamp: '19:42:11',
      player: { name: 'Alice', uid: 'uidAlice=', coords: null },
    });

    expect(
      parseAdmLine('19:45:00 | Player "Alice"(id=uidAlice=) has been disconnected', 2),
    ).toMatchObject({
      type: 'disconnect',
      player: { name: 'Alice', uid: 'uidAlice=' },
    });

    expect(parseAdmLine('19:48:00 | Chat("Alice"(id=uidAlice=)): hello all', 3)).toMatchObject({
      type: 'chat',
      player: { name: 'Alice', uid: 'uidAlice=' },
      message: 'hello all',
    });

    expect(
      parseAdmLine('19:50:00 | Player "Alice" (id=uidAlice= pos=<4512.3, 10200.1, 12.4>)', 4),
    ).toMatchObject({
      type: 'position',
      player: { name: 'Alice', uid: 'uidAlice=', coords: { x: 4512.3, y: 10200.1, z: 12.4 } },
    });
  });

  it('parses PvP hit, PvP kill, PvE kill, suicide, and base-building/raiding events', () => {
    expect(
      parseAdmLine(
        '19:43:18 | Player "Alice" (id=uidA= pos=<10, 20, 3>) [HP: 57.5] hit by Player "Bob" (id=uidB= pos=<50, 60, 4>) into Torso(0) for 42.5 damage (Bullet_556x45) with M4A1 from 69.2 meters',
        10,
      ),
    ).toMatchObject({
      type: 'hit',
      player: { name: 'Alice', uid: 'uidA=' },
      otherPlayer: { name: 'Bob', uid: 'uidB=', coords: { x: 50, y: 60, z: 4 } },
      zone: 'Torso',
      damage: 42.5,
      weapon: 'M4A1',
      distance: 69.2,
    });

    expect(
      parseAdmLine(
        '19:43:20 | Player "Alice" (DEAD) (id=uidA= pos=<10, 20, 3>) killed by Player "Bob" (id=uidB= pos=<50, 60, 4>) with M4A1 from 69.2 meters',
        11,
      ),
    ).toMatchObject({
      type: 'kill',
      player: { name: 'Alice', uid: 'uidA=' },
      otherPlayer: { name: 'Bob', uid: 'uidB=' },
      weapon: 'M4A1',
      distance: 69.2,
    });

    expect(
      parseAdmLine(
        '19:44:00 | Player "Alice" (DEAD) (id=uidA= pos=<10, 20, 3>) killed by Infected',
        12,
      ),
    ).toMatchObject({
      type: 'kill',
      otherPlayer: null,
      subject: 'Infected',
    });

    expect(
      parseAdmLine(
        '19:44:10 | Player "Alice" (DEAD) (id=uidA= pos=<10, 20, 3>) committed suicide',
        13,
      ),
    ).toMatchObject({ type: 'suicide' });

    expect(
      parseAdmLine(
        '19:46:30 | Player "Bob" (id=uidB= pos=<10, 20, 3>) dismantled Base wall from Fence with Crowbar',
        14,
      ),
    ).toMatchObject({
      type: 'dismantle',
      subject: 'Base wall from Fence with Crowbar',
    });
  });

  it('ignores non-event ADM header banners', () => {
    expect(parseAdmLine('AdminLog started on 2026-11-17 at 19:00:00', 1)).toBeNull();
  });
});

describe('readAdmEvents (Tier 2)', () => {
  it('excludes position heartbeats by default, filters by type & player, and returns newest-first with exact line numbers', async () => {
    const content = [
      'AdminLog started on 2026-11-17 at 19:00:00',
      '19:00:01 | Player "Alice" is connected (id=uidA=)',
      '19:01:00 | Player "Alice" (id=uidA= pos=<1, 2, 3>)',
      '19:02:00 | Player "Bob" (id=uidB= pos=<4, 5, 6>) dismantled Gate from Fence with Hatchet',
      '19:03:00 | Player "Alice" (DEAD) (id=uidA= pos=<1, 2, 3>) killed by Player "Bob" (id=uidB= pos=<4, 5, 6>) with AKM from 12.5 meters',
    ].join('\n');
    const { filePath, fileSize } = writeFile('DayZServer_x64.ADM', `${content}\n`);

    const defaultRes = await readAdmEvents({ filePath, fileSize });
    expect(defaultRes.events.map(e => ({ type: e.type, lineNumber: e.lineNumber }))).toEqual([
      { type: 'kill', lineNumber: 5 },
      { type: 'dismantle', lineNumber: 4 },
      { type: 'connect', lineNumber: 2 },
    ]);

    const bobOnly = await readAdmEvents({
      filePath,
      fileSize,
      types: ['kill', 'dismantle'],
      player: 'uidB',
    });
    expect(bobOnly.events).toHaveLength(2);
    expect(bobOnly.events[0]?.type).toBe('kill');

    const withLimit = await readAdmEvents({ filePath, fileSize, limit: 1, chunkBytes: 128 });
    expect(withLimit.truncated).toBe(true);
    expect(withLimit.events).toHaveLength(1);
    expect(withLimit.events[0]?.lineNumber).toBe(5);
  });
});

describe('parseAdmLine global chat (TD-SRV-029)', () => {
  it('reads the channel-prefixed chat form', () => {
    expect(parseAdmLine('10:00:00 | [Chat - Global]("A"(id=a=)): hello', 1)).toMatchObject({
      type: 'chat',
      player: { name: 'A', uid: 'a=' },
    });
  });
});
