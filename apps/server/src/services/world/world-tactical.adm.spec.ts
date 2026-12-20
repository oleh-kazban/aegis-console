import * as fs from 'node:fs';
import { utimesSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorldHarness, SERVER_ID, type WorldHarness } from './__fixtures__/world-harness';
import { MapPackService } from './map-pack.service';
import { WorldTacticalService } from './world-tactical.service';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, openSync: vi.fn(actual.openSync) };
});

const ADM = 'server/profiles/DayZServer_test.ADM';
const TELEMETRY = 'server/profiles/aegis-telemetry/players.json';

const POSITION_ALICE = '19:50:00 | Player "Alice" (id=uidAlice= pos=<4512.3, 10200.1, 12.4>)';
const KILL =
  '19:43:20 | Player "Alice" (DEAD) (id=uidA= pos=<10, 20, 3>) killed by Player "Bob" (id=uidB= pos=<50, 60, 4>) with M4A1 from 69.2 meters';
const HIT =
  '19:43:18 | Player "Alice" (id=uidA= pos=<10, 20, 3>) [HP: 57.5] hit by Player "Bob" (id=uidB= pos=<50, 60, 4>) into Torso(0) for 42.5 damage (Bullet_556x45) with M4A1 from 69.2 meters';
const SUICIDE = '19:44:10 | Player "Cara" (DEAD) (id=uidC= pos=<7, 8, 9>) committed suicide';
const DIED = '19:45:00 | Player "Dan" (DEAD) (id=uidD= pos=<70, 80, 9>) died. Stats> Water: 0';
const DISCONNECT = '19:51:00 | Player "Alice" (id=uidAlice=) has been disconnected';

describe('WorldTacticalService ADM fallback', () => {
  let h: WorldHarness;
  let service: WorldTacticalService;

  beforeEach(() => {
    h = createWorldHarness({ status: 'running' });
    service = new WorldTacticalService(h.db.db, new MapPackService(`${h.root}/maps`));
  });

  afterEach(() => h.dispose());

  const state = () => service.getServerTacticalState(SERVER_ID);

  it('reads ADM pos=<X, Z, Y> as x, north z and altitude y', () => {
    h.write(ADM, `${POSITION_ALICE}\n`);

    const result = state();

    expect(result.source).toBe('adm');
    expect(result.players).toEqual([
      expect.objectContaining({
        id: 'uidAlice=',
        name: 'Alice',
        x: 4512.3,
        z: 10200.1,
        y: 12.4,
        online: true,
        source: 'adm',
        lastSeen: '19:50:00',
      }),
    ]);
    expect(result.updatedAt).not.toBeNull();
  });

  it('marks players offline when the server is stopped and after a disconnect line', () => {
    h.write(ADM, `${POSITION_ALICE}\n`);
    h.setStatus('stopped');
    expect(state().players[0].online).toBe(false);

    h.setStatus('running');
    h.write(ADM, `${POSITION_ALICE}\n${DISCONNECT}\n`);
    const [alice] = state().players;
    expect(alice.online).toBe(false);
    expect(alice.lastSeen).toBe('19:51:00');
  });

  it('keeps one offline player at the disconnect position while the server runs', () => {
    h.write(
      ADM,
      [
        '10:00:00 | Player "A" (id=a= pos=<100, 200, 3>) is connected',
        '10:05:00 | Player "A" (id=a= pos=<400, 500, 6>) has been disconnected',
        '',
      ].join('\n'),
    );

    expect(state().players).toEqual([
      expect.objectContaining({
        id: 'a=',
        x: 400,
        z: 500,
        y: 6,
        online: false,
        lastSeen: '10:05:00',
      }),
    ]);
  });

  it('builds combat events newest first with the victim position as x and north z', () => {
    h.write(ADM, [HIT, KILL, SUICIDE, DIED, ''].join('\n'));

    const { events, players } = state();

    expect(events.map(e => e.type)).toEqual(['death', 'suicide', 'kill', 'hit']);
    expect(events.find(e => e.type === 'kill')).toEqual({
      id: 'adm-kill-19:43:20-10-20',
      type: 'kill',
      timestamp: '19:43:20',
      x: 10,
      z: 20,
      playerName: 'Alice',
      otherPlayerName: 'Bob',
      weapon: 'M4A1',
      distance: 69.2,
    });
    expect(players.map(p => p.name)).toEqual(['Alice', 'Bob', 'Cara', 'Dan']);
    expect(players.find(p => p.name === 'Bob')).toMatchObject({ x: 50, z: 60, y: 4 });
  });

  it('gives events stable ids that do not depend on the line index', () => {
    h.write(ADM, `${KILL}\n`);
    const before = state().events[0].id;
    h.write(ADM, `noise line\nmore noise\n${KILL}\n`);
    expect(state().events[0].id).toBe(before);
  });

  it('keeps at most the newest 150 events', () => {
    const lines = Array.from(
      { length: 160 },
      (_, i) =>
        `19:00:${String(i % 60).padStart(2, '0')} | Player "P${i}" (DEAD) (id=u${i}= pos=<${i}, 1, 1>) committed suicide`,
    );
    h.write(ADM, `${lines.join('\n')}\n`);

    const { events } = state();

    expect(events).toHaveLength(150);
    expect(events[0].playerName).toBe('P159');
    expect(events[149].playerName).toBe('P10');
  });

  it('reads the newest ADM file in the profile folder', () => {
    h.write('server/profiles/old.ADM', '19:00:00 | Player "Old" (id=o= pos=<1, 2, 3>)\n');
    const newest = h.write(ADM, `${POSITION_ALICE}\n`);
    const future = new Date(Date.now() + 60_000);
    utimesSync(newest, future, future);

    expect(state().players.map(p => p.name)).toEqual(['Alice']);
  });

  it('uses ADM, not stale telemetry, so a stopped server shows its last known positions', () => {
    h.write(
      TELEMETRY,
      JSON.stringify({
        updatedAt: new Date().toISOString(),
        players: [{ id: 'x', name: 'Ghost', x: 1, z: 2 }],
      }),
    );
    h.write(ADM, `${POSITION_ALICE}\n`);
    h.setStatus('stopped');

    const result = state();

    expect(result.source).toBe('adm');
    expect(result.players.map(p => p.name)).toEqual(['Alice']);
  });

  it('serves a cached snapshot while path, mtime, size and running state are unchanged', () => {
    const pinned = new Date('2026-06-01T10:00:00.000Z');
    const file = h.write(ADM, `${POSITION_ALICE}\n`);
    utimesSync(file, pinned, pinned);
    expect(state().players[0].name).toBe('Alice');

    // Same size and mtime, different content: only the cache can still answer "Alice".
    h.write(ADM, `${POSITION_ALICE.replace('Alice', 'Alicf')}\n`);
    utimesSync(file, pinned, pinned);
    expect(state().players[0].name).toBe('Alice');

    h.setStatus('stopped');
    expect(state().players[0].name).toBe('Alicf');
  });

  it('returns an empty snapshot when the ADM file vanishes before it is read, then recovers', () => {
    h.write(ADM, `${POSITION_ALICE}\n${KILL}\n`);
    vi.mocked(fs.openSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('ENOENT: rotated away'), { code: 'ENOENT' });
    });

    const failed = state();
    expect(failed).toMatchObject({ players: [], events: [], updatedAt: null });

    // Same file signature: the failed read must not have been cached.
    expect(state().players.map(p => p.name)).toContain('Alice');
  });

  it('drops the first partial line of a tail read and keeps only the last 1 MiB', () => {
    const TAIL = 1024 * 1024;
    const edge = '19:00:00 | Player "Edge" (id=edge= pos=<1, 2, 3>)';
    const last = '19:59:59 | Player "Tail" (id=tail= pos=<4, 5, 6>)\n';
    const garbageLen = TAIL - edge.length - 2 - last.length;
    // The tail window starts right after the 4-byte "AAAA" prefix, so "Edge" is a complete,
    // parseable line that only the partial-first-line rule can discard.
    h.write(ADM, `AAAA${edge}\n${'z'.repeat(garbageLen)}\n${last}`);

    expect(state().players.map(p => p.name)).toEqual(['Tail']);
  });

  it('keeps the first line of a file smaller than the tail window', () => {
    h.write(ADM, `${POSITION_ALICE}\n`);
    expect(state().players.map(p => p.name)).toEqual(['Alice']);
  });
});
