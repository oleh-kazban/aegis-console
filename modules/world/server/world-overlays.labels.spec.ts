import { describe, expect, it } from 'vitest';

import { parseExpansionRoamingLocations, parseExpansionSafeZones } from './world-overlays.service';
import { buildDynamicGasAiLayer, parseExpansionPatrols } from './world-overlays-ai';
import { buildLegend, toWorldPoint } from './world-overlays-common';
import { collectExpansionTraderZones } from './world-overlays-zones';
import { parseVanillaPlayerSpawnsXml, parseVanillaWorldEventsXml } from './world-vanilla-overlays';

const GAS_SITE = { name: 'Site', x: 1000, z: 2000, radius: 80 };

describe('overlay label references', () => {
  it('gives an unnamed patrol a numbered fallback with labelKey and labelIndex', () => {
    const layer = parseExpansionPatrols({
      Patrols: [
        {
          Name: 'Admin Patrol',
          Waypoints: [
            [100, 0, 100],
            [200, 0, 200],
          ],
        },
        {
          Waypoints: [
            [300, 0, 300],
            [400, 0, 400],
          ],
        },
        { Name: '   ', Waypoints: [[500, 0, 500]] },
      ],
    });

    const [named, unnamed] = layer?.polylines ?? [];
    expect(named.label).toBe('Admin Patrol');
    expect(named).not.toHaveProperty('labelKey');
    expect(named).not.toHaveProperty('labelIndex');
    expect(unnamed).toMatchObject({ label: 'AI Patrol #2', labelKey: 'aiPatrolN', labelIndex: 2 });
    expect(layer?.markers[0]).toMatchObject({
      label: 'AI Patrol #3',
      labelKey: 'aiPatrolN',
      labelIndex: 3,
    });
    expect(layer).toMatchObject({ labelKey: 'aiPatrols', count: 3 });
  });

  it('keeps an admin-authored static gas squad name without a key and numbers the rest', () => {
    const layer = parseExpansionPatrols(
      {
        Patrols: [
          { Name: 'NBC Alpha', ObjectClassName: 'ContaminatedArea_Static', Faction: 'West' },
          { ObjectClassName: 'ContaminatedArea_Static' },
        ],
      },
      [GAS_SITE],
    );

    const [alpha, second] = layer?.markers ?? [];
    expect(alpha.label).toBe('NBC Alpha');
    expect(alpha).not.toHaveProperty('labelKey');
    expect(second).toMatchObject({
      label: 'Static Gas Squad #2',
      labelKey: 'staticGasSquadN',
      labelIndex: 2,
    });
    expect(alpha.id).toBe('gas-static-0-0');
    expect(alpha.x).not.toBe(second.x);
  });

  it('places a single static gas squad exactly on the site', () => {
    const layer = parseExpansionPatrols(
      { Patrols: [{ ObjectClassName: 'contaminatedarea_static' }] },
      [GAS_SITE],
    );
    expect(layer?.markers[0]).toMatchObject({ x: 1000, z: 2000 });
  });

  it('skips patrols that are disabled, object-attached or have no usable waypoints', () => {
    expect(
      parseExpansionPatrols({ Enabled: 0, Patrols: [{ Waypoints: [[100, 0, 100]] }] }),
    ).toBeNull();
    expect(parseExpansionPatrols({})).toBeNull();
    expect(
      parseExpansionPatrols({
        Patrols: [
          { ObjectClassName: 'Some_Object', Waypoints: [[100, 0, 100]] },
          { Waypoints: [] },
          { Waypoints: [[1, 0, 1]] },
          {},
        ],
      }),
    ).toBeNull();
  });

  it('formats AI counts and closes LOOP patrols', () => {
    const layer = parseExpansionPatrols({
      Patrols: [
        {
          Name: 'Loop',
          Behaviour: 'LOOP',
          NumberOfAI: 2,
          NumberOfAIMax: 5,
          Loadout: 'Kit',
          Waypoints: [
            [100, 0, 100],
            [200, 0, 200],
          ],
        },
        {
          Name: 'Same',
          NumberOfAI: 3,
          NumberOfAIMax: 3,
          Waypoints: [
            [100, 0, 100],
            [200, 0, 200],
          ],
        },
      ],
    });
    expect(layer?.polylines[0].closed).toBe(true);
    expect(layer?.polylines[0].details).toContain('AI: 2–5');
    expect(layer?.polylines[0].details).toContain('Loadout: Kit');
    expect(layer?.polylines[1].closed).toBe(false);
    expect(layer?.polylines[1].details).toContain('AI: 3');
  });

  it('builds the dynamic gas AI layer only when both sites and dynamic squads exist', () => {
    const squads = [
      { Name: 'Hazmat', Faction: 'East', ObjectClassName: 'ContaminatedArea_Dynamic' },
      { ObjectClassName: 'ContaminatedArea_Dynamic' },
    ];
    expect(buildDynamicGasAiLayer(squads, [])).toBeNull();
    expect(buildDynamicGasAiLayer([{ ObjectClassName: 'Other' }], [GAS_SITE])).toBeNull();

    const layer = buildDynamicGasAiLayer(squads, [GAS_SITE]);
    expect(layer).toMatchObject({
      id: 'expansion-dynamic-gas-ai',
      labelKey: 'dynamicGasAi',
      count: 1,
    });
    expect(layer?.circles[0]).toMatchObject({ label: 'Site', radius: 80 });
    expect(layer?.circles[0].details).toBe('Dynamic Gas AI: Hazmat (East) · NBC Squad (RANDOM)');
  });

  it('numbers unnamed roaming zones and keeps named ones as authored', () => {
    const layer = parseExpansionRoamingLocations({
      RoamingLocations: [
        { Name: 'Camp', Position: [1000, 0, 1000], Radius: 50, Type: 'MilitaryBase' },
        { Position: [2000, 0, 2000], Radius: 60, Type: 'Capital' },
        { Position: [3000, 0, 3000], Radius: 70, Type: 'DeerStand' },
        { Position: [4000, 0, 4000], Radius: 80 },
        { Position: [5000, 0, 5000], Radius: 90, Enabled: 0 },
        { Position: [6000, 0, 6000], Radius: 0 },
        { Position: [1, 0, 1], Radius: 10 },
      ],
    });

    const [camp, second] = layer?.circles ?? [];
    expect(camp.label).toBe('Camp');
    expect(camp).not.toHaveProperty('labelKey');
    expect(second).toMatchObject({ label: 'AI Zone #2', labelKey: 'aiZoneN', labelIndex: 2 });
    expect(layer?.count).toBe(4);
    expect(layer?.legend?.map(l => l.labelKey).sort()).toEqual([
      'roamingHunting',
      'roamingMilitary',
      'roamingOther',
      'roamingSettlements',
    ]);
    expect(parseExpansionRoamingLocations({})).toBeNull();
    expect(parseExpansionRoamingLocations({ RoamingLocations: [] })).toBeNull();
  });

  it('numbers every safe zone with a key and an index', () => {
    const layer = parseExpansionSafeZones({
      CircleZones: [
        { Center: [100, 0, 100], Radius: 20 },
        { Center: [5, 0, 5], Radius: 20 },
        { Center: [300, 0, 300], Radius: 40 },
      ],
    });
    expect(layer?.circles.map(c => [c.label, c.labelKey, c.labelIndex])).toEqual([
      ['Safe Zone #1', 'safeZoneN', 1],
      ['Safe Zone #3', 'safeZoneN', 3],
    ]);
    expect(parseExpansionSafeZones({ Enabled: 0, CircleZones: [] })).toBeNull();
    expect(parseExpansionSafeZones({ CircleZones: [] })).toBeNull();
  });

  it('keys the fixed vanilla event labels and leaves the legend keyed too', () => {
    const layer = parseVanillaWorldEventsXml(
      '<e><event name="StaticHeliCrash"><pos x="100" z="200"/><pos x="bad" z="1"/></event><event name="StaticPoliceSituation"><pos x="300" z="400"/></event></e>',
    );
    expect(layer?.markers.map(m => [m.label, m.labelKey])).toEqual([
      ['Heli Crash', 'heliCrash'],
      ['Police', 'police'],
    ]);
    expect(layer?.legend?.map(l => l.labelKey).sort()).toEqual(['heliCrash', 'police']);
    expect(
      parseVanillaWorldEventsXml('<e><event name="AnimalWolf"><pos x="1" z="1"/></event></e>'),
    ).toBeNull();
  });

  it('keeps admin-authored spawn group names without a key and keys the flat fallback', () => {
    const grouped = parseVanillaPlayerSpawnsXml(
      '<s><fresh><group name="Coast"><pos x="10" z="20"/></group></fresh></s>',
    );
    expect(grouped?.markers[0].label).toBe('Fresh Spawn (Coast)');
    expect(grouped?.markers[0]).not.toHaveProperty('labelKey');

    const flat = parseVanillaPlayerSpawnsXml(
      '<s><fresh><pos x="10" z="20"/><pos x="x" z="y"/></fresh></s>',
    );
    expect(flat?.markers).toHaveLength(1);
    expect(flat?.markers[0]).toMatchObject({ label: 'Fresh Spawn', labelKey: 'freshSpawn' });

    const noFresh = parseVanillaPlayerSpawnsXml('<s><pos x="10" z="20"/></s>');
    expect(noFresh?.markers).toHaveLength(1);
    expect(parseVanillaPlayerSpawnsXml('<s></s>')).toBeNull();
  });
});

describe('overlay helpers', () => {
  it('toWorldPoint reads [X, Y, Z] and [X, Z], rounds, and drops local offsets and bad input', () => {
    expect(toWorldPoint([100.04, 5, 200.06])).toEqual({ x: 100, z: 200.1 });
    expect(toWorldPoint([100, 200])).toEqual({ x: 100, z: 200 });
    expect(toWorldPoint([10, 0, 10])).toBeNull();
    expect(toWorldPoint([11, 0, 10])).toEqual({ x: 11, z: 10 });
    expect(toWorldPoint([100])).toBeNull();
    expect(toWorldPoint(undefined)).toBeNull();
    expect(toWorldPoint([Number.NaN, 0, 100])).toBeNull();
  });

  it('buildLegend sorts by count and only adds labelKey when mapped', () => {
    const counts = new Map([
      ['A', { color: '#111', count: 1 }],
      ['B', { color: '#222', count: 3 }],
    ]);
    expect(buildLegend(counts, { B: 'bKey' })).toEqual([
      { label: 'B', labelKey: 'bKey', color: '#222', count: 3 },
      { label: 'A', color: '#111', count: 1 },
    ]);
  });

  it('collectExpansionTraderZones returns null without zones or NPCs and a legend only for both', () => {
    expect(collectExpansionTraderZones([], [])).toBeNull();
    const npc = { id: 'n', label: 'Trader', color: '#f59e0b', x: 100, z: 100 };
    const onlyNpc = collectExpansionTraderZones([], [npc]);
    expect(onlyNpc).toMatchObject({ labelKey: 'traders', count: 1 });
    expect(onlyNpc?.legend).toBeUndefined();
  });
});
