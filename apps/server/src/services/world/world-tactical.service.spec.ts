import { utimesSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildPackZip, catchServiceError } from './__fixtures__/map-pack-zip';
import { createWorldHarness, SERVER_ID, type WorldHarness } from './__fixtures__/world-harness';
import { MapPackService } from './map-pack.service';
import { WorldTacticalService } from './world-tactical.service';

const TELEMETRY = 'server/profiles/aegis-telemetry/players.json';

function isoAgo(ms: number): string {
  return new Date(Date.now() - ms).toISOString();
}

function player(over: Record<string, unknown> = {}) {
  return { id: 'p1', name: 'Alice', x: 100, z: 200, ...over };
}

describe('WorldTacticalService telemetry', () => {
  let h: WorldHarness;
  let service: WorldTacticalService;

  beforeEach(() => {
    h = createWorldHarness({ status: 'running' });
    const packs = new MapPackService(path.join(h.root, 'maps'));
    packs.importPackZip(buildPackZip());
    service = new WorldTacticalService(h.db.db, packs);
  });

  afterEach(() => h.dispose());

  const state = () => service.getServerTacticalState(SERVER_ID);

  it('answers 404 SERVER_NOT_FOUND for an unknown server', () => {
    const err = catchServiceError(() =>
      service.getServerTacticalState('99999999-9999-4999-a999-999999999999'),
    );
    expect(err.statusCode).toBe(404);
    expect(err.errorCode).toBe('SERVER_NOT_FOUND');
  });

  it('uses fresh telemetry of a running server and matches the map pack by world name', () => {
    const updatedAt = isoAgo(5_000);
    h.write(TELEMETRY, JSON.stringify({ updatedAt, players: [player({ y: 12, heading: 90 })] }));

    const result = state();

    expect(result.source).toBe('telemetry');
    expect(result.worldName).toBe('testmap');
    expect(result.matchedMapId).toBe('testmap');
    expect(result.updatedAt).toBe(updatedAt);
    expect(result.players).toEqual([
      expect.objectContaining({
        id: 'p1',
        name: 'Alice',
        x: 100,
        z: 200,
        y: 12,
        heading: 90,
        online: true,
        source: 'telemetry',
        lastSeen: updatedAt,
      }),
    ]);
  });

  it('coerces Enforce Script 0/1 flags to booleans and keeps Terje fields optional', () => {
    h.write(
      TELEMETRY,
      JSON.stringify({
        updatedAt: isoAgo(1_000),
        players: [
          player({
            unconscious: 1,
            alive: 0,
            inVehicle: true,
            terje: { contusion: 1, painLevel: 2 },
          }),
          player({ id: 'p2', name: 'Bob', terje: {} }),
        ],
      }),
    );

    const [alice, bob] = state().players;

    expect(alice.unconscious).toBe(true);
    expect(alice.alive).toBe(false);
    expect(alice.inVehicle).toBe(true);
    expect(alice.terje).toEqual({ contusion: true, painLevel: 2 });
    expect(bob.terje).toEqual({});
    expect(bob.unconscious).toBeNull();
    expect(bob.health).toBeNull();
  });

  it('adds a live vehicles layer with occupied and empty legend counts', () => {
    h.write(
      TELEMETRY,
      JSON.stringify({
        updatedAt: isoAgo(1_000),
        players: [],
        vehicles: [
          { id: 'v1', type: 'Truck', x: 10, z: 20, health: 50.4, occupied: 1 },
          { id: 'v2', type: 'Sedan', x: 30, z: 40, occupied: 0 },
          { id: 'v3', type: 'Sedan', x: 50, z: 60 },
        ],
      }),
    );

    const result = state();

    expect(result.vehicles.map(v => [v.id, v.occupied])).toEqual([
      ['v1', true],
      ['v2', false],
      ['v3', false],
    ]);
    const layer = result.overlays[0];
    expect(layer).toMatchObject({ id: 'live-vehicles', labelKey: 'liveVehicles', count: 3 });
    expect(layer.legend?.map(l => [l.labelKey, l.count])).toEqual([
      ['occupied', 1],
      ['empty', 2],
    ]);
    expect(layer.markers.map(m => m.id)).toEqual(['veh-v1', 'veh-v2', 'veh-v3']);
    expect(layer.markers[0].details).toBe('Occupied · HP: 50% · 10, 20');
  });

  it('adds no vehicles layer when telemetry has no vehicles', () => {
    h.write(TELEMETRY, JSON.stringify({ updatedAt: isoAgo(1_000), players: [player()] }));
    expect(state().overlays).toEqual([]);
  });

  it('accepts a 29 s old snapshot and rejects a 31 s old one', () => {
    h.write(TELEMETRY, JSON.stringify({ updatedAt: isoAgo(29_000), players: [player()] }));
    expect(state().source).toBe('telemetry');

    h.write(TELEMETRY, JSON.stringify({ updatedAt: isoAgo(31_000), players: [player()] }));
    const stale = state();
    expect(stale.source).toBe('none');
    expect(stale.players).toEqual([]);
  });

  it('ignores a fresh snapshot when the server is not running', () => {
    h.write(TELEMETRY, JSON.stringify({ updatedAt: isoAgo(1_000), players: [player()] }));
    h.setStatus('stopped');

    const result = state();

    expect(result.source).toBe('none');
    expect(result.players).toEqual([]);
  });

  it('falls back to the file mtime when the snapshot has no updatedAt', () => {
    const file = h.write(TELEMETRY, JSON.stringify({ players: [player()] }));
    expect(state().source).toBe('telemetry');

    const old = new Date(Date.now() - 120_000);
    utimesSync(file, old, old);
    expect(state().source).toBe('none');
  });

  it('falls back to the file mtime when updatedAt is not a date', () => {
    const file = h.write(TELEMETRY, JSON.stringify({ updatedAt: 'garbage', players: [player()] }));
    expect(state().source).toBe('telemetry');

    const old = new Date(Date.now() - 120_000);
    utimesSync(file, old, old);
    expect(state().source).toBe('none');
  });

  it.each([
    ['invalid JSON', '{nope'],
    ['a schema mismatch', JSON.stringify({ players: [{ id: 'p1' }] })],
    ['an array root', '[]'],
  ])('falls back to the ADM log for %s', (_label, content) => {
    h.write(TELEMETRY, content);
    expect(state().source).toBe('none');
  });

  it('ignores a snapshot larger than 2 MiB', () => {
    const padding = 'x'.repeat(2 * 1024 * 1024 + 1);
    h.write(
      TELEMETRY,
      JSON.stringify({ updatedAt: isoAgo(1_000), players: [player({ name: padding })] }),
    );
    expect(state().source).toBe('none');
  });

  it('returns source none with empty lists and null updatedAt when nothing exists', () => {
    const result = state();
    expect(result).toMatchObject({
      source: 'none',
      updatedAt: null,
      players: [],
      events: [],
      vehicles: [],
      overlays: [],
    });
  });

  it('degrades cleanly on a vanilla server with no mod and no Expansion folders', () => {
    const result = state();
    expect(result.overlays).toEqual([]);
    expect(result.matchedMapId).toBe('testmap');
  });

  it('reports a null matchedMapId when no pack matches the world', () => {
    const lonely = new WorldTacticalService(h.db.db, new MapPackService(path.join(h.root, 'none')));
    expect(lonely.getServerTacticalState(SERVER_ID).matchedMapId).toBeNull();
  });
});
