import { describe, expect, it } from 'vitest';

import {
  parseCfgEffectAreaJson,
  parseMapGroupPosXml,
  parseMapGroupProtoXml,
  parseTypesXml,
} from './world-loot.service';

describe('world-loot XML/JSON parsers', () => {
  it('parses types.xml entries with category, usages, and tiers', () => {
    const xml = `
      <types>
        <type name="M4A1">
          <nominal>10</nominal>
          <min>4</min>
          <category name="weapons"/>
          <usage name="Military"/>
          <usage name="ContaminatedArea"/>
          <value name="Tier3"/>
          <value name="Tier4"/>
        </type>
      </types>
    `;
    const map = new Map();
    parseTypesXml(xml, map);

    expect(map.get('M4A1')).toEqual({
      name: 'M4A1',
      nominal: 10,
      min: 4,
      category: 'weapons',
      usages: ['Military', 'ContaminatedArea'],
      tiers: ['Tier3', 'Tier4'],
    });
  });

  it('links mapgroupproto.xml and mapgrouppos.xml into world [x, z] loot spawn points', () => {
    const protoXml = `
      <prototype>
        <group name="Land_Mil_Barracks1">
          <usage name="Military"/>
          <container name="lootFloor">
            <category name="weapons"/>
            <point pos="1 0 1" range="0.5"/>
            <point pos="2 0 2" range="0.5"/>
          </container>
        </group>
      </prototype>
    `;
    const posXml = `
      <map>
        <group name="Land_Mil_Barracks1" pos="4500.5 339.2 10200.4" rpy="0 0 0" a="0"/>
      </map>
    `;

    const protos = parseMapGroupProtoXml(protoXml);
    const points = parseMapGroupPosXml(posXml, protos);

    expect(points).toEqual([
      {
        x: 4500.5,
        z: 10200.4,
        group: 'Land_Mil_Barracks1',
        usages: ['Military'],
        categories: ['weapons'],
        weight: 2,
      },
    ]);
  });

  it('parses static gas zones from cfgEffectArea.json using [X, Y_alt, Z_north]', () => {
    const raw = JSON.stringify({
      Areas: [
        {
          AreaName: 'Ship-Bow',
          Type: 'ContaminatedArea_Static',
          Data: { Pos: [13917, 0, 11178], Radius: 75 },
        },
      ],
    });
    expect(parseCfgEffectAreaJson(raw)).toEqual([
      { name: 'Ship-Bow', type: 'ContaminatedArea_Static', x: 13917, z: 11178, radius: 75 },
    ]);
  });
});
