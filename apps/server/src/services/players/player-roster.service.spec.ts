import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { PlayerRosterService, type PlayerSighting } from './player-roster.service';

const GUID = '0123456789abcdef0123456789abcdef';
const OLD = new Date('2026-12-01T10:00:00.000Z');
const NEW = new Date('2026-12-02T10:00:00.000Z');

let instance: DatabaseInstance;
let roster: PlayerRosterService;

beforeEach(() => {
  instance = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  const row = {
    installPath: '/opt/dayz',
    profilePath: 'profiles',
    missionPath: 'mpmissions/dayzOffline.chernarusplus',
    createdAt: now,
    updatedAt: now,
  };
  instance.db
    .insert(servers)
    .values([
      { ...row, id: 'a', name: 'A' },
      { ...row, id: 'b', name: 'B', gamePort: 2402 },
    ])
    .run();
  roster = new PlayerRosterService({ db: instance.db });
});

afterEach(() => instance.close());

const sighting = (overrides: Partial<PlayerSighting> = {}): PlayerSighting => ({
  guid: GUID,
  name: 'Old Name',
  ip: '192.0.2.1',
  steam64: null,
  seenAt: OLD,
  ...overrides,
});

describe('PlayerRosterService', () => {
  it('moves the name, IP and last-seen time forward for a newer sighting', () => {
    roster.record('a', [sighting()]);

    roster.record('a', [
      sighting({ guid: GUID.toUpperCase(), name: 'New Name', ip: '192.0.2.2', seenAt: NEW }),
    ]);

    expect(roster.list('a')).toEqual([
      {
        guid: GUID,
        name: 'New Name',
        ip: '192.0.2.2',
        steam64: null,
        firstSeenAt: OLD,
        lastSeenAt: NEW,
      },
    ]);
  });

  it('never replaces a newer name or time with an older sighting', () => {
    roster.record('a', [sighting({ name: 'New Name', ip: '192.0.2.2', seenAt: NEW })]);

    roster.record('a', [sighting({ steam64: '76561198000000001' })]);

    expect(roster.list('a')).toEqual([
      {
        guid: GUID,
        name: 'New Name',
        ip: '192.0.2.2',
        steam64: '76561198000000001',
        firstSeenAt: OLD,
        lastSeenAt: NEW,
      },
    ]);
  });

  it('keeps the IP and Steam64 when a later sighting has none', () => {
    roster.record('a', [sighting({ steam64: '76561198000000001' })]);

    roster.record('a', [sighting({ ip: null, seenAt: NEW })]);

    expect(roster.list('a')[0]).toMatchObject({
      ip: '192.0.2.1',
      steam64: '76561198000000001',
    });
  });

  it('reads a player who was only seen in a log as having no IP', () => {
    roster.record('a', [sighting({ ip: null })]);

    expect(roster.list('a')[0]?.ip).toBeNull();
  });

  it('keeps each server apart', () => {
    roster.record('a', [sighting()]);

    expect(roster.list('b')).toEqual([]);
  });

  it('stores none of a batch when one sighting cannot be stored', () => {
    const broken = sighting({ guid: 'f'.repeat(32), name: null as unknown as string });

    expect(() => roster.record('a', [sighting(), broken])).toThrow();

    expect(roster.list('a')).toEqual([]);
  });

  it('lists more than 500 players, newest first', () => {
    const many = Array.from({ length: 501 }, (_, index) =>
      sighting({
        guid: index.toString(16).padStart(32, '0'),
        seenAt: new Date(OLD.getTime() + index * 1000),
      }),
    );

    roster.record('a', many);

    const listed = roster.list('a');
    expect(listed).toHaveLength(501);
    expect(listed[0]?.lastSeenAt.getTime()).toBe(OLD.getTime() + 500_000);
  });

  it('prunes players of every server last seen before the limit, and no others', () => {
    roster.record('a', [sighting({ seenAt: new Date(NEW.getTime() - 1000) })]);
    roster.record('b', [sighting({ seenAt: NEW })]);

    roster.prune(NEW);

    expect(roster.list('a')).toEqual([]);
    expect(roster.list('b')).toHaveLength(1);
  });
});
