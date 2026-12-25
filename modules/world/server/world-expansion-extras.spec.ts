import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  collectExpansionAirdrops,
  collectExpansionQuestNpcs,
  collectExpansionTraderNpcs,
  parseExpansionAirdrop,
  parseExpansionQuestNpc,
  parseExpansionTraderMapText,
} from './world-expansion-extras';
import { collectServerMapOverlays } from './world-overlays.service';

describe('world-expansion-extras', () => {
  it('parses Expansion trader .map NPC lines', () => {
    const mapText = [
      'ExpansionTraderMirek.Altar_Clothing|8228.65 469.46 9049.21|-139 0 0|name:Mirek,loadout:Survivor',
      '// comment line',
    ].join('\n');

    const markers = parseExpansionTraderMapText(mapText);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      label: 'Mirek (Altar Clothing)',
      x: 8228.7,
      z: 9049.2,
    });
  });

  it('parses active Quest NPCs and skips inactive ones', () => {
    expect(
      parseExpansionQuestNpc(
        {
          Active: 1,
          NPCName: 'Rolf',
          NPCFaction: 'InvincibleObservers',
          Position: [8225.4, 469.3, 9034.4],
        },
        'Altar_Quest_NPC',
      ),
    ).toMatchObject({ label: 'Rolf', x: 8225.4, z: 9034.4 });

    expect(
      parseExpansionQuestNpc({ Active: 0, NPCName: 'Disabled', Position: [5000, 0, 5000] }, 'Old'),
    ).toBeNull();
  });

  it('parses enabled Airdrop zones and skips disabled ones', () => {
    const parsed = parseExpansionAirdrop(
      {
        Enabled: 1,
        MissionName: 'Random_Balota',
        Container: 'Random',
        DropLocation: { x: 5043, z: 2505, Name: 'Balota', Radius: 100 },
      },
      'Airdrop_Random_Balota',
    );
    expect(parsed?.circle).toMatchObject({ label: 'Balota', x: 5043, z: 2505, radius: 100 });

    expect(
      parseExpansionAirdrop(
        { Enabled: 0, DropLocation: { x: 5043, z: 2505, Name: 'Off', Radius: 100 } },
        'Off',
      ),
    ).toBeNull();
  });

  it('returns empty results safely when no Expansion installation exists (vanilla server)', () => {
    const emptyDir = mkdtempSync(path.join(tmpdir(), 'aegis-vanilla-only-'));
    try {
      expect(collectExpansionAirdrops(emptyDir)).toBeNull();
      expect(collectExpansionQuestNpcs(emptyDir, emptyDir)).toBeNull();
      expect(collectExpansionTraderNpcs(emptyDir, emptyDir)).toEqual([]);
      expect(collectServerMapOverlays(emptyDir, emptyDir)).toEqual([]);
      expect(collectServerMapOverlays(null, null)).toEqual([]);
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  // A regular file where a folder is expected exists, but cannot be listed.
  it.each([
    [
      'trader NPCs',
      'expansion/traders',
      (dir: string) => collectExpansionTraderNpcs(dir, null),
      [],
    ],
    [
      'quest NPCs',
      'expansion/quests/npcs',
      (dir: string) => collectExpansionQuestNpcs(dir, null),
      null,
    ],
    ['airdrops', 'expansion/missions', (dir: string) => collectExpansionAirdrops(dir), null],
  ])('returns no %s when its folder cannot be listed', (_label, relative, collect, empty) => {
    const missionDir = mkdtempSync(path.join(tmpdir(), 'aegis-unlistable-'));
    try {
      const target = path.join(missionDir, relative);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, 'not a folder');

      expect(collect(missionDir)).toEqual(empty);
    } finally {
      rmSync(missionDir, { recursive: true, force: true });
    }
  });
});
