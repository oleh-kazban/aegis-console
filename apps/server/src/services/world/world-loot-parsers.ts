import type { LootEffectZoneDto, LootSpawnPointDto } from '@aegis/api-contracts';

export interface ProtoGroupInfo {
  usages: string[];
  categories: string[];
  weight: number;
}

export interface ParsedTypeEntry {
  name: string;
  nominal: number;
  min: number;
  category: string | null;
  usages: string[];
  tiers: string[];
}

export function extractAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}="([^"]+)"`, 'i');
  return re.exec(tag)?.[1]?.trim() ?? null;
}

/** Removes XML comments with indexOf scans, so an unclosed `<!--` cannot cause regex backtracking. */
export function stripXmlComments(xml: string): string {
  let out = '';
  let pos = 0;
  for (;;) {
    const start = xml.indexOf('<!--', pos);
    if (start === -1) return out + xml.slice(pos);
    out += xml.slice(pos, start);
    const end = xml.indexOf('-->', start + 4);
    if (end === -1) return out;
    pos = end + 3;
  }
}

/**
 * Walks `<tag name="...">body</tag>` and self-closing `<tag name="..."/>` blocks in linear time:
 * a bounded regex finds each opening tag, indexOf finds its closing tag.
 */
export function forEachNamedBlock(
  xml: string,
  tagName: string,
  visit: (name: string, body: string) => void,
): void {
  const openRe = new RegExp(`<${tagName}\\s+name="([^"]+)"[^>]*>`, 'gi');
  const closeTag = `</${tagName}>`;
  const lowerXml = xml.toLowerCase();
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(xml)) !== null) {
    const name = match[1].trim();
    if (match[0].endsWith('/>')) {
      if (name) visit(name, '');
      continue;
    }
    const closeAt = lowerXml.indexOf(closeTag, openRe.lastIndex);
    if (closeAt === -1) break;
    if (name) visit(name, xml.slice(openRe.lastIndex, closeAt));
    openRe.lastIndex = closeAt + closeTag.length;
  }
}

function extractUniqueTagNames(xmlFragment: string, tagName: string): string[] {
  const values: string[] = [];
  const re = new RegExp(`<${tagName}\\s+name="([^"]+)"`, 'gi');
  for (const m of xmlFragment.matchAll(re)) {
    const val = m[1].trim();
    if (val && !values.includes(val)) values.push(val);
  }
  return values;
}

export function parseTypesXml(rawXml: string, target: Map<string, ParsedTypeEntry>): void {
  forEachNamedBlock(stripXmlComments(rawXml), 'type', (name, body) => {
    const nominal = Number(/<nominal>(\d+)<\/nominal>/i.exec(body)?.[1] ?? 0);
    const min = Number(/<min>(\d+)<\/min>/i.exec(body)?.[1] ?? 0);
    const category = /<category\s+name="([^"]+)"/i.exec(body)?.[1]?.trim() ?? null;

    target.set(name, {
      name,
      nominal: Number.isFinite(nominal) ? nominal : 0,
      min: Number.isFinite(min) ? min : 0,
      category,
      usages: extractUniqueTagNames(body, 'usage'),
      tiers: extractUniqueTagNames(body, 'value'),
    });
  });
}

export function parseMapGroupProtoXml(rawXml: string): Map<string, ProtoGroupInfo> {
  const protos = new Map<string, ProtoGroupInfo>();
  forEachNamedBlock(stripXmlComments(rawXml), 'group', (name, body) => {
    const pointMatches = body.match(/<point\s+/gi);
    protos.set(name, {
      usages: extractUniqueTagNames(body, 'usage'),
      categories: extractUniqueTagNames(body, 'category'),
      weight: Math.max(1, pointMatches ? pointMatches.length : 0),
    });
  });
  return protos;
}

export function parseMapGroupPosXml(
  rawXml: string,
  protos: Map<string, ProtoGroupInfo>,
): LootSpawnPointDto[] {
  const points: LootSpawnPointDto[] = [];
  const groupTagRe = /<group\b[^<>]+>/gi;

  for (const match of stripXmlComments(rawXml).matchAll(groupTagRe)) {
    const tag = match[0];
    const group = extractAttr(tag, 'name');
    const posRaw = extractAttr(tag, 'pos');
    if (!group || !posRaw) continue;

    const posParts = posRaw.split(/\s+/).map(Number);
    if (posParts.length < 3 || posParts.some(n => !Number.isFinite(n))) continue;

    const proto = protos.get(group);
    if (!proto || (proto.usages.length === 0 && proto.categories.length === 0)) continue;

    // DayZ mapgrouppos.xml uses pos="X Y_altitude Z_north"
    points.push({
      x: Math.round(posParts[0] * 10) / 10,
      z: Math.round(posParts[2] * 10) / 10,
      group,
      usages: [...proto.usages],
      categories: [...proto.categories],
      weight: proto.weight,
    });
  }

  return points;
}

interface RawEffectArea {
  AreaName?: string;
  Type?: string;
  Data?: { Pos?: number[]; Radius?: number };
}

export function parseCfgEffectAreaJson(rawJson: string): LootEffectZoneDto[] {
  try {
    const parsed = JSON.parse(rawJson) as { Areas?: RawEffectArea[] };
    if (!Array.isArray(parsed.Areas)) return [];
    const zones: LootEffectZoneDto[] = [];
    for (const area of parsed.Areas) {
      const pos = area.Data?.Pos;
      const radius = area.Data?.Radius;
      if (!Array.isArray(pos) || pos.length < 2) continue;
      const x = pos[0];
      // DayZ cfgEffectArea.json uses [X, Y_altitude, Z_north] (3 elements); fall back to [X, Z] if 2.
      const z = pos.length >= 3 ? pos[2] : pos[1];
      if (
        typeof x !== 'number' ||
        typeof z !== 'number' ||
        !Number.isFinite(x) ||
        !Number.isFinite(z) ||
        typeof radius !== 'number' ||
        !Number.isFinite(radius) ||
        radius <= 0
      ) {
        continue;
      }
      zones.push({
        name: area.AreaName?.trim() || 'Effect Area',
        type: area.Type?.trim() || 'ContaminatedArea_Static',
        x,
        z,
        radius,
      });
    }
    return zones;
  } catch {
    return [];
  }
}
