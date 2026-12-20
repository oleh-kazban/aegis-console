import * as fs from 'node:fs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  collectExpansionAirdrops,
  collectExpansionQuestNpcs,
  collectExpansionTraderNpcs,
  parseExpansionAirdrop,
  parseExpansionQuestNpc,
  parseExpansionTraderMapText,
} from './world-expansion-extras';
import { collectServerMapOverlays } from './world-overlays.service';
import { parseExpansionPatrols } from './world-overlays-ai';
import { readDynamicGasSites, readStaticGasSites } from './world-overlays-zones';
import { parseVanillaPlayerSpawnsXml } from './world-vanilla-overlays';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, openSync: vi.fn(actual.openSync) };
});

describe('collectServerMapOverlays on disk', () => {
  let mission: string;
  let profile: string;
  let root: string;

  const put = (base: string, rel: string, content: unknown) => {
    const target = path.join(base, ...rel.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content));
  };

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-overlays-'));
    mission = path.join(root, 'mission');
    profile = path.join(root, 'profile');
    mkdirSync(mission);
    mkdirSync(profile);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('returns no layers for a vanilla mission with no data files', () => {
    expect(collectServerMapOverlays(mission, profile)).toEqual([]);
    expect(collectServerMapOverlays(null, profile)).toEqual([]);
    expect(collectServerMapOverlays(mission, null)).toEqual([]);
  });

  it('puts vanilla layers first and then Expansion layers in a fixed order', () => {
    put(
      mission,
      'cfgeventspawns.xml',
      '<e><event name="StaticTrain"><pos x="500" z="600"/></event></e>',
    );
    put(mission, 'cfgplayerspawnpoints.xml', '<s><fresh><pos x="50" z="60"/></fresh></s>');
    put(mission, 'expansion/settings/AIPatrolSettings.json', {
      Patrols: [
        {
          Name: 'P',
          Waypoints: [
            [100, 0, 100],
            [200, 0, 200],
          ],
        },
      ],
    });
    put(mission, 'expansion/settings/AILocationSettings.json', {
      RoamingLocations: [{ Name: 'R', Position: [300, 0, 300], Radius: 50 }],
    });
    put(mission, 'expansion/settings/SafeZoneSettings.json', {
      CircleZones: [{ Center: [400, 0, 400], Radius: 30 }],
    });
    put(mission, 'expansion/missions/Airdrop_Test.json', {
      DropLocation: { x: 700, z: 800, Name: 'Drop', Radius: 90 },
    });

    expect(collectServerMapOverlays(mission, profile).map(l => l.id)).toEqual([
      'vanilla-world-events',
      'vanilla-player-spawns',
      'expansion-patrols',
      'expansion-roaming',
      'expansion-safezones',
      'expansion-airdrops',
    ]);
  });

  it('prefers the mission settings file over the profile one', () => {
    const patrol = (name: string) => ({
      Patrols: [
        {
          Name: name,
          Waypoints: [
            [100, 0, 100],
            [200, 0, 200],
          ],
        },
      ],
    });
    put(mission, 'expansion/settings/AIPatrolSettings.json', patrol('FromMission'));
    put(profile, 'ExpansionMod/Settings/AIPatrolSettings.json', patrol('FromProfile'));
    expect(collectServerMapOverlays(mission, profile)[0].polylines[0].label).toBe('FromMission');

    rmSync(path.join(mission, 'expansion'), { recursive: true });
    expect(collectServerMapOverlays(mission, profile)[0].polylines[0].label).toBe('FromProfile');
  });

  it('ignores invalid and oversize (over 5 MiB) Expansion config files', () => {
    put(mission, 'expansion/settings/SafeZoneSettings.json', '{nope');
    put(
      mission,
      'expansion/settings/AILocationSettings.json',
      JSON.stringify({ RoamingLocations: [], pad: 'x'.repeat(5 * 1024 * 1024 + 1) }),
    );
    expect(collectServerMapOverlays(mission, profile)).toEqual([]);
  });

  const CAP = 5 * 1024 * 1024;
  /** Valid content padded with trailing spaces to exactly `bytes`. */
  const padded = (content: string, bytes: number) => content.padEnd(bytes, ' ');

  it.each([
    [
      'cfgeventspawns.xml',
      '<e><event name="StaticTrain"><pos x="500" z="600"/></event></e>',
      'vanilla-world-events',
    ],
    [
      'cfgplayerspawnpoints.xml',
      '<s><fresh><pos x="50" z="60"/></fresh></s>',
      'vanilla-player-spawns',
    ],
  ])('parses %s at 5 MiB and ignores it one byte above', (file, xml, layerId) => {
    put(mission, file, padded(xml, CAP));
    expect(collectServerMapOverlays(mission, null).map(l => l.id)).toEqual([layerId]);

    put(mission, file, padded(xml, CAP + 1));
    expect(collectServerMapOverlays(mission, null)).toEqual([]);
  });

  it('ignores dynamic gas sites in an oversize cfgeventspawns.xml', () => {
    const xml = '<e><event name="StaticContaminatedArea"><pos x="111" z="222"/></event></e>';
    put(mission, 'cfgeventspawns.xml', padded(xml, CAP + 1));
    expect(readDynamicGasSites(mission)).toEqual([]);
  });

  it('ignores an oversize Expansion trader .map and keeps the others', () => {
    const line = (name: string) => `Trader.Food|500 0 600|0 0 0|name:${name}\n`;
    put(mission, 'expansion/traders/big.map', padded(line('Big'), CAP + 1));
    put(mission, 'expansion/traders/small.map', line('Small'));
    expect(collectExpansionTraderNpcs(mission, null).map(m => m.label)).toEqual(['Small (Food)']);
  });

  it('anchors static gas squads to static gas zones from cfgEffectArea.json', () => {
    put(mission, 'cfgEffectArea.json', {
      Areas: [
        {
          AreaName: 'North',
          Type: 'ContaminatedArea_Static',
          Data: { Pos: [1000, 0, 2000], Radius: 90 },
        },
        {
          AreaName: 'Near North',
          Type: 'ContaminatedArea_Static',
          Data: { Pos: [1100, 0, 2000], Radius: 90 },
        },
        {
          AreaName: 'Dyn',
          Type: 'ContaminatedArea_Dynamic',
          Data: { Pos: [5000, 0, 5000], Radius: 90 },
        },
        { AreaName: 'Bad', Data: {} },
      ],
    });
    put(mission, 'expansion/settings/AIPatrolSettings.json', {
      Patrols: [{ Name: 'NBC', ObjectClassName: 'ContaminatedArea_Static' }],
    });

    const [layer] = collectServerMapOverlays(mission, profile);

    expect(readStaticGasSites(mission).map(s => s.name)).toEqual(['North']);
    expect(layer.markers.map(m => [m.label, m.x, m.z])).toEqual([['NBC', 1000, 2000]]);
  });

  it('reads dynamic gas sites from Expansion missions, else from cfgeventspawns.xml', () => {
    put(
      mission,
      'cfgeventspawns.xml',
      '<e><event name="StaticContaminatedArea"><pos x="111" z="222"/><pos x="bad" z="1"/></event></e>',
    );
    expect(readDynamicGasSites(mission)).toEqual([
      { name: 'Dynamic Gas #1', x: 111, z: 222, radius: 100 },
    ]);

    put(mission, 'expansion/missions/ContaminatedArea_One.json', {
      MissionName: 'Toxic',
      Data: { Pos: [900, 0, 800], Radius: 150 },
    });
    put(mission, 'expansion/missions/ContaminatedArea_Off.json', {
      Enabled: 0,
      Data: { Pos: [900, 0, 800] },
    });
    put(mission, 'expansion/missions/ContaminatedArea_NoPos.json', { Data: {} });
    expect(readDynamicGasSites(mission)).toEqual([{ name: 'Toxic', x: 900, z: 800, radius: 150 }]);

    expect(readDynamicGasSites(null)).toEqual([]);
    expect(readStaticGasSites(null)).toEqual([]);
  });

  it('collects trader zones and trader NPC markers', () => {
    put(mission, 'expansion/traderzones/Zone1.json', {
      m_DisplayName: 'Market',
      Position: [1500, 0, 1600],
      Radius: 40,
    });
    put(mission, 'expansion/traderzones/NoRadius.json', { Position: [1700, 0, 1800] });
    put(mission, 'expansion/traderzones/Broken.json', '{nope');
    put(
      mission,
      'expansion/traders/Camp.map',
      'ExpansionTraderX.Role_One|2000 0 2100|0 0 0|name:Ivan\n',
    );

    const layer = collectServerMapOverlays(mission, profile).find(
      l => l.id === 'expansion-traders',
    );

    expect(layer?.count).toBe(3);
    expect(layer?.circles.map(c => c.label)).toEqual(['Market']);
    expect(layer?.markers.map(m => m.label).sort()).toEqual([
      'Ivan (Role One)',
      'Market',
      'NoRadius',
    ]);
    expect(layer?.legend?.map(l => l.labelKey)).toEqual(['traderZones', 'traderNpcs']);
  });
});

describe('world-expansion-extras on disk and edge parsing', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-extras-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const put = (rel: string, content: unknown) => {
    const target = path.join(root, ...rel.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content));
  };

  it('collects active quest NPCs from the profile folder and ignores inactive or broken files', () => {
    put('ExpansionMod/Quests/NPCs/Rolf.json', { NPCName: 'Rolf', Position: [2000, 0, 3000] });
    put('ExpansionMod/Quests/NPCs/Off.json', { Active: 0, Position: [2000, 0, 3000] });
    put('ExpansionMod/Quests/NPCs/Bad.json', '{nope');
    put('ExpansionMod/Quests/NPCs/readme.txt', 'x');

    const layer = collectExpansionQuestNpcs(null, root);

    expect(layer).toMatchObject({ id: 'expansion-quest-npcs', labelKey: 'questNpcs', count: 1 });
    expect(layer?.markers[0]).toMatchObject({
      id: 'quest-npc-Rolf',
      label: 'Rolf',
      x: 2000,
      z: 3000,
    });
  });

  it('returns null quest and airdrop layers when the folders hold nothing usable', () => {
    put('expansion/quests/npcs/Off.json', { Active: 0, Position: [2000, 0, 3000] });
    put('expansion/missions/Airdrop_Off.json', { Enabled: 0, DropLocation: { x: 500, z: 500 } });
    put('expansion/missions/Other.json', { DropLocation: { x: 500, z: 500 } });

    expect(collectExpansionQuestNpcs(root, null)).toBeNull();
    expect(collectExpansionAirdrops(root)).toBeNull();
    expect(collectExpansionAirdrops(null)).toBeNull();
  });

  it('collects airdrop circles and pins', () => {
    put('expansion/missions/Airdrop_A.json', {
      MissionName: 'Alpha',
      Container: 'Red',
      DropLocation: { x: 500.04, z: 600, Radius: -1 },
    });

    const layer = collectExpansionAirdrops(root);

    expect(layer).toMatchObject({ labelKey: 'airdrops', count: 1 });
    expect(layer?.circles[0]).toMatchObject({ label: 'Alpha', radius: 100, x: 500 });
    expect(layer?.markers[0].details).toBe('Airdrop Zone · Container: Red · Radius: 100 m');
  });

  it('reads trader NPCs from the mission or profile folder and returns [] when absent', () => {
    expect(collectExpansionTraderNpcs(root, root)).toEqual([]);
    put('ExpansionMod/Traders/Shop.map', 'ExpansionTraderY.Clerk|3000 0 3100|0 0 0|\n');
    put('ExpansionMod/Traders/notes.txt', 'ignored');

    const markers = collectExpansionTraderNpcs(null, root);

    expect(markers.map(m => m.label)).toEqual(['Clerk']);
  });

  it('parses trader map lines defensively', () => {
    const markers = parseExpansionTraderMapText(
      [
        '# comment',
        '// comment',
        '',
        'NoPipes',
        'A.B|1 2|0|',
        'A.B|x y z|0|',
        'A.B|5 0 5|0|',
        'Plain|900 0 800|0|name:Q',
      ].join('\n'),
    );
    expect(markers.map(m => m.label)).toEqual(['Q (Plain)']);
  });

  it('rejects quest NPCs and airdrops with unusable coordinates', () => {
    expect(parseExpansionQuestNpc({ Position: [1] }, 'a')).toBeNull();
    expect(parseExpansionQuestNpc({}, 'a')).toBeNull();
    expect(parseExpansionQuestNpc({ Position: [Number.NaN, 0, 5000] }, 'a')).toBeNull();
    expect(parseExpansionQuestNpc({ Position: [5, 0, 5] }, 'a')).toBeNull();
    expect(parseExpansionQuestNpc({ Position: [2000, 3000] }, 'my_npc')?.label).toBe('my npc');
    expect(parseExpansionAirdrop({}, 'a')).toBeNull();
    expect(parseExpansionAirdrop({ DropLocation: { x: Number.NaN, z: 500 } }, 'a')).toBeNull();
    expect(parseExpansionAirdrop({ DropLocation: { x: 5, z: 5 } }, 'a')).toBeNull();
  });
});

describe('unreadable data files', () => {
  let mission: string;

  beforeEach(() => {
    mission = mkdtempSync(path.join(tmpdir(), 'aegis-unreadable-'));
  });

  afterEach(() => {
    rmSync(mission, { recursive: true, force: true });
  });

  it('ignores event and spawn files that exist but cannot be read as text', () => {
    mkdirSync(path.join(mission, 'cfgeventspawns.xml'));
    mkdirSync(path.join(mission, 'cfgplayerspawnpoints.xml'));

    expect(readDynamicGasSites(mission)).toEqual([]);
    expect(collectServerMapOverlays(mission, null)).toEqual([]);
  });

  // A folder in place of the file opens without an error on Windows, so the failure is injected.
  it('returns no dynamic gas sites when cfgeventspawns.xml cannot be opened', () => {
    writeFileSync(
      path.join(mission, 'cfgeventspawns.xml'),
      '<e><event name="StaticContaminatedArea"><pos x="111" z="222"/></event></e>',
    );
    vi.mocked(fs.openSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    });

    expect(readDynamicGasSites(mission)).toEqual([]);
  });

  it('colours a patrol of an unknown faction from the fallback palette', () => {
    const layer = parseExpansionPatrols({
      Patrols: [
        {
          Faction: 'Zombies',
          Waypoints: [
            [100, 0, 100],
            [200, 0, 200],
          ],
        },
      ],
    });
    expect(layer?.polylines[0].color).toMatch(/^#[0-9a-f]{6}$/);
    expect(layer?.legend?.[0].label).toBe('Zombies');
  });

  it('skips a grouped spawn position with bad coordinates', () => {
    const layer = parseVanillaPlayerSpawnsXml(
      '<s><fresh><group name="G"><pos x="a" z="b"/><pos x="10" z="20"/></group></fresh></s>',
    );
    expect(layer?.markers).toHaveLength(1);
  });
});
