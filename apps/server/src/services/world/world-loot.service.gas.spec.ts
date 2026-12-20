import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPackZip, catchServiceError } from './__fixtures__/map-pack-zip';
import { createWorldHarness, SERVER_ID, type WorldHarness } from './__fixtures__/world-harness';
import { MapPackService } from './map-pack.service';
import { WorldLootService } from './world-loot.service';

const PROTO = `<prototype>
  <group name="Barn"><usage name="Farm"/><container name="c"><category name="tools"/><point pos="0 0 0"/></container></group>
  <group name="Hut"><usage name="Village"/><container name="c"><point pos="0 0 0"/></container></group>
</prototype>`;

const POS = `<map>
  <group name="Barn" pos="1000 0 1000"/>
  <group name="Barn" pos="5000 0 5000"/>
  <group name="Hut" pos="1010 0 1010"/>
</map>`;

const GAS = JSON.stringify({
  Areas: [
    {
      AreaName: 'Zone',
      Type: 'ContaminatedArea_Static',
      Data: { Pos: [1000, 0, 1000], Radius: 100 },
    },
  ],
});

const TYPES = `<types>
  <type name="Hoe"><nominal>4</nominal><min>1</min><category name="tools"/><usage name="Farm"/></type>
  <type name="Gasmask"><nominal>2</nominal><usage name="ContaminatedArea"/></type>
  <type name="Orphan"><nominal>3</nominal><usage name="Prison"/></type>
</types>`;

describe('WorldLootService', () => {
  let h: WorldHarness;
  let service: WorldLootService;

  beforeEach(() => {
    h = createWorldHarness();
    const packs = new MapPackService(path.join(h.root, 'maps'));
    packs.importPackZip(buildPackZip());
    service = new WorldLootService(h.db.db, packs);
    writeFileSync(path.join(h.missionDir, 'mapgroupproto.xml'), PROTO);
    writeFileSync(path.join(h.missionDir, 'mapgrouppos.xml'), POS);
    mkdirSync(path.join(h.missionDir, 'db'), { recursive: true });
    writeFileSync(path.join(h.missionDir, 'db', 'types.xml'), TYPES);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    h.dispose();
  });

  const load = () => service.getServerLootData(SERVER_ID);

  it('answers 404 SERVER_NOT_FOUND for an unknown server', () => {
    const err = catchServiceError(() =>
      service.getServerLootData('99999999-9999-4999-a999-999999999999'),
    );
    expect(err.statusCode).toBe(404);
    expect(err.errorCode).toBe('SERVER_NOT_FOUND');
  });

  it('tags only the buildings inside a gas zone, not every building of the same group', () => {
    writeFileSync(path.join(h.missionDir, 'cfgEffectArea.json'), GAS);

    const { spawnPoints } = load();

    const barns = spawnPoints.filter(sp => sp.group === 'Barn');
    expect(barns).toHaveLength(2);
    expect(barns.find(sp => sp.x === 1000)?.usages).toEqual(['Farm', 'ContaminatedArea']);
    expect(barns.find(sp => sp.x === 5000)?.usages).toEqual(['Farm']);
    expect(spawnPoints.find(sp => sp.group === 'Hut')?.usages).toEqual([
      'Village',
      'ContaminatedArea',
    ]);
  });

  it('counts matching buildings per item from the tagged buildings only', () => {
    writeFileSync(path.join(h.missionDir, 'cfgEffectArea.json'), GAS);

    const result = load();
    const spawnCount = (name: string) => result.items.find(i => i.name === name)?.spawnPointCount;

    expect(spawnCount('Hoe')).toBe(2);
    expect(spawnCount('Gasmask')).toBe(2);
    expect(spawnCount('Orphan')).toBe(0);
    expect(result.diagnostics).toEqual({
      typesFilesCount: 1,
      buildingsCount: 3,
      zeroSpawnItems: 1,
    });
    expect(result.zones).toEqual([
      { name: 'Zone', type: 'ContaminatedArea_Static', x: 1000, z: 1000, radius: 100 },
    ]);
  });

  it('leaves buildings untouched when there are no gas zones', () => {
    const { spawnPoints, usages } = load();
    expect(spawnPoints.every(sp => !sp.usages.includes('ContaminatedArea'))).toBe(true);
    expect(usages).toContain('Farm');
  });

  it('lists categories, usages and tiers alphabetically, ignoring case', () => {
    // Each pair sorts the other way round by character code.
    writeFileSync(
      path.join(h.missionDir, 'db', 'types.xml'),
      `<types>
        <type name="A"><category name="Weapons"/><usage name="Military"/><value name="Tier2"/></type>
        <type name="B"><category name="food"/><usage name="coast"/><value name="tier1"/></type>
      </types>`,
    );

    const { categories, usages, tiers } = load();

    expect(categories).toEqual(['food', 'tools', 'Weapons']);
    expect(usages).toEqual(['coast', 'Farm', 'Military', 'Village']);
    expect(tiers).toEqual(['tier1', 'Tier2']);
  });

  it('does not tag the same building twice across repeated loads', () => {
    writeFileSync(path.join(h.missionDir, 'cfgEffectArea.json'), GAS);
    load();
    const again = load();
    const gassed = again.spawnPoints.find(sp => sp.x === 1000 && sp.group === 'Barn');
    expect(gassed?.usages.filter(u => u === 'ContaminatedArea')).toHaveLength(1);
  });

  it('reports the matched map pack and only the mission folder name, never an absolute path', () => {
    h.db.sqlite.prepare('UPDATE servers SET mission_path = ?').run(h.missionDir);

    const result = load();

    expect(result.missionPath).toBe('dayzOffline.testmap');
    expect(result.matchedMapId).toBe('testmap');
    expect(JSON.stringify(result)).not.toContain(h.root);
  });

  it('returns an empty result with the basename only when the mission folder is missing', () => {
    h.db.sqlite
      .prepare('UPDATE servers SET mission_path = ?')
      .run(path.join(h.root, 'secret', 'dir', 'dayzOffline.testmap2'));

    const result = load();

    expect(result.missionPath).toBe('dayzOffline.testmap2');
    expect(result.items).toEqual([]);
    expect(result.spawnPoints).toEqual([]);
    expect(result.diagnostics).toEqual({
      typesFilesCount: 0,
      buildingsCount: 0,
      zeroSpawnItems: 0,
    });
  });

  it('returns a null missionPath when the server has an empty mission path and no mission is found', () => {
    h.db.sqlite.prepare("UPDATE servers SET mission_path = ''").run();
    expect(load().missionPath).toBeNull();
  });

  it('skips a CE file larger than 20 MiB', () => {
    vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    writeFileSync(
      path.join(h.missionDir, 'db', 'types.xml'),
      Buffer.alloc(20 * 1024 * 1024 + 1, 0x20),
    );

    const result = load();

    expect(result.items).toEqual([]);
    expect(result.diagnostics.typesFilesCount).toBe(1);
    expect(process.emitWarning).toHaveBeenCalled();
  });

  it('reads additional types files from cfgeconomycore.xml and ignores paths that leave the mission', () => {
    mkdirSync(path.join(h.missionDir, 'custom'));
    writeFileSync(
      path.join(h.missionDir, 'custom', 'extra.xml'),
      '<types><type name="Extra"><nominal>1</nominal></type></types>',
    );
    writeFileSync(
      path.join(h.root, 'outside.xml'),
      '<types><type name="Outside"><nominal>1</nominal></type></types>',
    );
    writeFileSync(
      path.join(h.missionDir, 'cfgeconomycore.xml'),
      `<economycore>
        <!-- <ce folder="ignored"><file name="x.xml" type="types"/></ce> -->
        <ce folder="custom"><file name="extra.xml" type="types"/><file name="spawn.xml" type="spawnabletypes"/><file type="types"/></ce>
        <ce folder="../../.."><file name="outside.xml" type="types"/></ce>
        <ce folder="unclosed"><file name="a.xml" type="types"/>
      </economycore>`,
    );

    const names = load().items.map(i => i.name);

    expect(names).toContain('Extra');
    expect(names).not.toContain('Outside');
  });

  it('serves a cached result until a source file changes', () => {
    const typesFile = path.join(h.missionDir, 'db', 'types.xml');
    const pinned = new Date('2026-06-01T10:00:00.000Z');
    utimesSync(typesFile, pinned, pinned);
    const first = load();

    // Same size and mtime with different content can only come from the cache.
    writeFileSync(typesFile, TYPES.replace('Hoe', 'Hop'));
    utimesSync(typesFile, pinned, pinned);
    expect(load().items.map(i => i.name)).toEqual(first.items.map(i => i.name));

    writeFileSync(typesFile, TYPES.replace('Hoe', 'Hopper'));
    expect(load().items.map(i => i.name)).toContain('Hopper');
  });

  it('evicts the oldest cache entry beyond 16 servers without failing', () => {
    // Exercised through 17 distinct server ids sharing the same mission.
    const insert = h.db.sqlite.prepare(
      `INSERT INTO servers (id, name, status, install_path, profile_path, mission_path, game_port, query_port, created_at, updated_at)
       SELECT ?, ?, status, install_path, profile_path, mission_path, ?, ?, created_at, updated_at FROM servers WHERE id = ?`,
    );
    for (let i = 0; i < 17; i++) {
      const id = `22222222-2222-4222-a222-${String(i).padStart(12, '0')}`;
      insert.run(id, `Clone ${i}`, 3000 + i, 28000 + i, SERVER_ID);
      expect(service.getServerLootData(id).diagnostics.buildingsCount).toBe(3);
    }
    expect(load().diagnostics.buildingsCount).toBe(3);
  });
});
