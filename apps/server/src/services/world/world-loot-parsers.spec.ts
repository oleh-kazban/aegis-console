import { describe, expect, it } from 'vitest';

import {
  extractAttr,
  forEachNamedBlock,
  parseCfgEffectAreaJson,
  parseMapGroupPosXml,
  parseMapGroupProtoXml,
  parseTypesXml,
  stripXmlComments,
} from './world-loot-parsers';

function collect(xml: string, tag: string): [string, string][] {
  const seen: [string, string][] = [];
  forEachNamedBlock(xml, tag, (name, body) => seen.push([name, body]));
  return seen;
}

describe('stripXmlComments', () => {
  it('removes comments and keeps the surrounding markup', () => {
    expect(stripXmlComments('a<!-- x -->b<!--y-->c')).toBe('abc');
  });

  it('drops everything after an unclosed comment without hanging', () => {
    expect(stripXmlComments(`keep<!-- ${'-'.repeat(50_000)}`)).toBe('keep');
  });
});

describe('forEachNamedBlock', () => {
  it('visits a block with its body', () => {
    expect(collect('<type name="A"><nominal>1</nominal></type>', 'type')).toEqual([
      ['A', '<nominal>1</nominal>'],
    ]);
  });

  it('visits self-closing elements with an empty body', () => {
    expect(collect('<type name="A"/><type name="B" />', 'type')).toEqual([
      ['A', ''],
      ['B', ''],
    ]);
  });

  it('matches the closing tag case-insensitively', () => {
    expect(collect('<type name="A">x</TYPE><type name="B">y</Type>', 'type')).toEqual([
      ['A', 'x'],
      ['B', 'y'],
    ]);
  });

  it('stops without throwing at an unclosed block, keeping earlier blocks', () => {
    expect(collect('<type name="A">x</type><type name="B">never closed', 'type')).toEqual([
      ['A', 'x'],
    ]);
  });

  it('finishes quickly on a long run of unclosed opening tags', () => {
    const xml = '<type name="A">'.repeat(20_000);
    const started = Date.now();
    expect(collect(xml, 'type')).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('skips elements with a blank name', () => {
    expect(collect('<type name=" ">x</type><type name="B"/>', 'type')).toEqual([['B', '']]);
  });
});

describe('parseTypesXml', () => {
  it('ignores types that are commented out', () => {
    const map = new Map();
    parseTypesXml(
      '<types><!-- <type name="Hidden"><nominal>5</nominal></type> --><type name="Shown"><nominal>2</nominal></type></types>',
      map,
    );
    expect([...map.keys()]).toEqual(['Shown']);
  });

  it('parses a self-closing type with zero nominal and min', () => {
    const map = new Map();
    parseTypesXml('<types><type name="Bare"/></types>', map);
    expect(map.get('Bare')).toEqual({
      name: 'Bare',
      nominal: 0,
      min: 0,
      category: null,
      usages: [],
      tiers: [],
    });
  });

  it('deduplicates repeated usages and tiers', () => {
    const map = new Map();
    parseTypesXml(
      '<type name="A"><usage name="Farm"/><usage name="Farm"/><value name="Tier1"/><value name="Tier1"/></type>',
      map,
    );
    expect(map.get('A')?.usages).toEqual(['Farm']);
    expect(map.get('A')?.tiers).toEqual(['Tier1']);
  });

  it('lets a later file override an earlier type of the same name', () => {
    const map = new Map();
    parseTypesXml('<type name="A"><nominal>1</nominal></type>', map);
    parseTypesXml('<type name="A"><nominal>9</nominal></type>', map);
    expect(map.get('A')?.nominal).toBe(9);
  });
});

describe('parseMapGroupProtoXml and parseMapGroupPosXml', () => {
  const proto = `<prototype>
    <group name="G1"><usage name="Military"/><container name="c"><category name="weapons"/><point pos="0 0 0"/></container></group>
    <group name="Empty"/>
  </prototype>`;

  it('weights a group by its point count, with a minimum of 1', () => {
    const protos = parseMapGroupProtoXml(proto);
    expect(protos.get('G1')?.weight).toBe(1);
    expect(protos.get('Empty')).toEqual({ usages: [], categories: [], weight: 1 });
  });

  it('copies the usages and categories arrays for every building', () => {
    const protos = parseMapGroupProtoXml(proto);
    const points = parseMapGroupPosXml(
      '<map><group name="G1" pos="100 0 200"/><group name="G1" pos="300 0 400"/></map>',
      protos,
    );

    expect(points).toHaveLength(2);
    expect(points[0].usages).not.toBe(points[1].usages);
    expect(points[0].categories).not.toBe(points[1].categories);
    expect(points[0].usages).not.toBe(protos.get('G1')?.usages);

    points[0].usages.push('ContaminatedArea');
    expect(points[1].usages).toEqual(['Military']);
    expect(protos.get('G1')?.usages).toEqual(['Military']);
  });

  it('skips unknown groups, groups without usage or category, comments and bad positions', () => {
    const protos = parseMapGroupProtoXml(proto);
    const points = parseMapGroupPosXml(
      `<map>
        <!-- <group name="G1" pos="1 2 3"/> -->
        <group name="Unknown" pos="1 2 3"/>
        <group name="Empty" pos="1 2 3"/>
        <group name="G1" pos="1 2"/>
        <group name="G1" pos="a b c"/>
        <group name="G1"/>
      </map>`,
      protos,
    );
    expect(points).toEqual([]);
  });
});

describe('parseCfgEffectAreaJson', () => {
  it('uses [X, Z] when the position has only two elements and applies the name and type defaults', () => {
    expect(
      parseCfgEffectAreaJson(JSON.stringify({ Areas: [{ Data: { Pos: [5, 7], Radius: 10 } }] })),
    ).toEqual([{ name: 'Effect Area', type: 'ContaminatedArea_Static', x: 5, z: 7, radius: 10 }]);
  });

  it.each([
    ['invalid JSON', '{nope'],
    ['no Areas array', '{}'],
    ['a zero radius', JSON.stringify({ Areas: [{ Data: { Pos: [1, 2, 3], Radius: 0 } }] })],
    ['a short position', JSON.stringify({ Areas: [{ Data: { Pos: [1], Radius: 5 } }] })],
    [
      'non-numeric coordinates',
      JSON.stringify({ Areas: [{ Data: { Pos: ['a', 0, 'b'], Radius: 5 } }] }),
    ],
  ])('returns no zones for %s', (_label, raw) => {
    expect(parseCfgEffectAreaJson(raw)).toEqual([]);
  });
});

describe('extractAttr', () => {
  it('reads an attribute case-insensitively and trims it', () => {
    expect(extractAttr('<file NAME=" a.xml " type="types"/>', 'name')).toBe('a.xml');
    expect(extractAttr('<file/>', 'name')).toBeNull();
  });
});
