import { describe, expect, it } from 'vitest';

import {
  parseExpansionPatrols,
  parseExpansionRoamingLocations,
  parseExpansionSafeZones,
} from './world-overlays.service';

describe('world-overlays Expansion parsers', () => {
  it('parses world-coordinate patrols and skips object-attached relative patrols', () => {
    const layer = parseExpansionPatrols({
      Enabled: 1,
      Patrols: [
        {
          Name: 'Object Patrol',
          ObjectClassName: 'Land_Wreck_sed01_aban1_police',
          Waypoints: [[-0.01, 1.3, 1.1]],
        },
        {
          Name: 'Berezino North-East',
          Faction: 'RANDOM',
          Behaviour: 'ROAMING',
          NumberOfAI: 2,
          NumberOfAIMax: 4,
          Waypoints: [
            [13200, 0, 10538],
            [13400, 0, 10700],
          ],
        },
        {
          Name: 'Svetloyarsk',
          Faction: 'West',
          Behaviour: 'HALT',
          NumberOfAI: 3,
          Waypoints: [[13968.9, 0, 13515.5]],
        },
      ],
    });

    expect(layer).not.toBeNull();
    expect(layer?.count).toBe(2);
    expect(layer?.polylines).toHaveLength(1);
    expect(layer?.polylines[0].points).toEqual([
      { x: 13200, z: 10538 },
      { x: 13400, z: 10700 },
    ]);
    expect(layer?.markers).toHaveLength(1);
    expect(layer?.markers[0]).toMatchObject({ label: 'Svetloyarsk', x: 13968.9, z: 13515.5 });
  });

  it('parses Expansion Safe Zones with [X, Y_alt, Z_north] centers', () => {
    const layer = parseExpansionSafeZones({
      Enabled: 1,
      CircleZones: [{ Center: [8183.91, 0, 9054.84], Radius: 150 }],
    });

    expect(layer).not.toBeNull();
    expect(layer?.circles).toEqual([
      {
        id: 'safezone-0',
        label: 'Safe Zone #1',
        labelKey: 'safeZoneN',
        labelIndex: 1,
        details: 'Radius: 150 m',
        x: 8183.9,
        z: 9054.8,
        radius: 150,
      },
    ]);
  });

  it('parses Expansion AILocationSettings RoamingLocations and skips disabled entries', () => {
    const layer = parseExpansionRoamingLocations({
      RoamingLocations: [
        {
          Name: 'MB Pavlovo',
          Position: [2150, 0, 3360],
          Radius: 300,
          Type: 'Military',
          Enabled: 1,
        },
        { Name: 'Disabled', Position: [1000, 0, 1000], Radius: 100, Type: 'Local', Enabled: 0 },
      ],
    });

    expect(layer).not.toBeNull();
    expect(layer?.count).toBe(1);
    expect(layer?.circles[0]).toMatchObject({
      label: 'MB Pavlovo',
      x: 2150,
      z: 3360,
      radius: 300,
    });
  });
});
