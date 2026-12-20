import { describe, expect, it } from 'vitest';

import { parseVanillaPlayerSpawnsXml, parseVanillaWorldEventsXml } from './world-vanilla-overlays';

describe('world-vanilla-overlays XML parsers', () => {
  it('parses Heli Crash, Convoy, Police, and Train spawns from cfgeventspawns.xml', () => {
    const xml = `
      <eventposdef>
        <event name="StaticHeliCrash">
          <pos x="4500.5" z="10200.2" a="0" />
        </event>
        <event name="StaticMilitaryConvoy">
          <pos x="6100.0" z="7800.0" a="90" />
        </event>
        <event name="StaticPoliceCar">
          <pos x="6778.0" z="2321.0" a="180" />
        </event>
        <event name="StaticTrain">
          <pos x="12372.0" z="9760.0" a="45" />
        </event>
        <event name="AnimalWolf">
          <pos x="1000.0" z="1000.0" />
        </event>
      </eventposdef>
    `;

    const layer = parseVanillaWorldEventsXml(xml);
    expect(layer).not.toBeNull();
    expect(layer?.count).toBe(4);
    expect(layer?.legend).toHaveLength(4);
    expect(layer?.markers.map(m => m.label)).toEqual(['Heli Crash', 'Convoy', 'Police', 'Train']);
  });

  it('parses grouped fresh player spawns from cfgplayerspawnpoints.xml', () => {
    const xml = `
      <playerspawnpoints>
        <fresh>
          <generator_posbubbles>
            <group name="WestCherno">
              <pos x="6063.01" z="1931.90" />
              <pos x="5933.96" z="2171.07" />
            </group>
          </generator_posbubbles>
        </fresh>
      </playerspawnpoints>
    `;

    const layer = parseVanillaPlayerSpawnsXml(xml);
    expect(layer).not.toBeNull();
    expect(layer?.count).toBe(2);
    expect(layer?.markers[0]).toMatchObject({
      label: 'Fresh Spawn (WestCherno)',
      x: 6063,
      z: 1931.9,
    });
  });
});
