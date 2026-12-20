import { eq } from 'drizzle-orm';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import type {
  LootEffectZoneDto,
  LootItemSummaryDto,
  LootSpawnPointDto,
  ServerLootMapResponseDto,
} from '@aegis/api-contracts';
import { type DsmDatabase, servers } from '@aegis/database';

import { ServiceError } from '../service-error';

import type { MapPackService } from './map-pack.service';
import {
  extractAttr,
  parseCfgEffectAreaJson,
  type ParsedTypeEntry,
  parseMapGroupPosXml,
  parseMapGroupProtoXml,
  parseTypesXml,
  type ProtoGroupInfo,
  stripXmlComments,
} from './world-loot-parsers';
import { readFileCapped } from './world-overlays-common';
import { resolveServerMissionDir, resolveServerWorldName } from './world-tactical.service';

export {
  parseCfgEffectAreaJson,
  parseMapGroupPosXml,
  parseMapGroupProtoXml,
  parseTypesXml,
} from './world-loot-parsers';

interface CacheEntry {
  signature: string;
  result: Omit<ServerLootMapResponseDto, 'matchedMapId'>;
}

const MAX_CACHE_ENTRIES = 16;
const MAX_CE_FILE_BYTES = 20 * 1024 * 1024;

function collectEconomyCoreTypesFiles(missionDir: string): string[] {
  const xml = readOptionalUtf8(path.join(missionDir, 'cfgeconomycore.xml'));
  if (!xml) return [];

  const resolvedRoot = path.resolve(missionDir);
  const found: string[] = [];
  const ceOpenRe = /<ce\s+folder="([^"]+)"[^>]*>/gi;
  const fileTagRe = /<file\b[^<>]+>/gi;
  const cleanXml = stripXmlComments(xml);

  let ceMatch: RegExpExecArray | null;
  while ((ceMatch = ceOpenRe.exec(cleanXml)) !== null) {
    const folder = ceMatch[1].trim();
    const closeAt = cleanXml.indexOf('</ce>', ceOpenRe.lastIndex);
    if (closeAt === -1) break;
    const block = cleanXml.slice(ceOpenRe.lastIndex, closeAt);
    ceOpenRe.lastIndex = closeAt + 5;
    for (const fileTag of block.matchAll(fileTagRe)) {
      const resolved = resolveTypesFileTag(fileTag[0], missionDir, resolvedRoot, folder);
      if (resolved) found.push(resolved);
    }
  }
  return found;
}

function resolveTypesFileTag(
  tag: string,
  missionDir: string,
  resolvedRoot: string,
  folder: string,
): string | null {
  if (extractAttr(tag, 'type')?.toLowerCase() !== 'types') return null;
  const relName = extractAttr(tag, 'name');
  if (!relName) return null;
  const resolved = path.resolve(missionDir, folder, relName);
  const rel = path.relative(resolvedRoot, resolved);
  const inside = !rel.startsWith('..') && !path.isAbsolute(rel);
  return inside && existsSync(resolved) ? resolved : null;
}

function discoverTypesFiles(missionDir: string): string[] {
  const files: string[] = [];
  const baseTypes = path.join(missionDir, 'db', 'types.xml');
  if (existsSync(baseTypes)) {
    files.push(baseTypes);
  }
  files.push(...collectEconomyCoreTypesFiles(missionDir));
  return files;
}

function tagBuildingsInGasZones(
  spawnPoints: LootSpawnPointDto[],
  zones: LootEffectZoneDto[],
): void {
  if (zones.length === 0 || spawnPoints.length === 0) return;
  for (const sp of spawnPoints) {
    const insideGas = zones.some(zone => Math.hypot(sp.x - zone.x, sp.z - zone.z) <= zone.radius);
    if (insideGas && !sp.usages.includes('ContaminatedArea')) {
      sp.usages.push('ContaminatedArea');
    }
  }
}

function buildFilesSignature(files: string[]): string {
  return files
    .map(filePath => {
      try {
        const st = statSync(filePath);
        return `${filePath}:${st.mtimeMs}:${st.size}`;
      } catch {
        return `${filePath}:missing`;
      }
    })
    .join('|');
}

function countMatchingBuildings(entry: ParsedTypeEntry, spawnPoints: LootSpawnPointDto[]): number {
  if (entry.usages.length === 0 || spawnPoints.length === 0) return 0;
  const usageNeedles = new Set(entry.usages.map(u => u.toLowerCase()));
  const catNeedle = entry.category?.toLowerCase() ?? null;

  let count = 0;
  for (const sp of spawnPoints) {
    const hasUsage = sp.usages.some(u => usageNeedles.has(u.toLowerCase()));
    if (!hasUsage) continue;
    const catMatches =
      !catNeedle ||
      sp.categories.length === 0 ||
      sp.categories.some(c => c.toLowerCase() === catNeedle);
    if (catMatches) count++;
  }
  return count;
}

function readOptionalUtf8(filePath: string): string | null {
  try {
    const { text, size } = readFileCapped(filePath, MAX_CE_FILE_BYTES);
    if (text === null) {
      process.emitWarning(
        `Skipped ${path.basename(filePath)}: ${size} bytes exceeds the CE file cap.`,
      );
    }
    return text;
  } catch {
    return null;
  }
}

function buildLootSummary(
  typesMap: Map<string, ParsedTypeEntry>,
  spawnPoints: LootSpawnPointDto[],
): {
  categories: string[];
  usages: string[];
  tiers: string[];
  items: LootItemSummaryDto[];
  zeroSpawnItems: number;
} {
  const categoriesSet = new Set<string>();
  const usagesSet = new Set<string>();
  const tiersSet = new Set<string>();

  for (const sp of spawnPoints) {
    for (const u of sp.usages) usagesSet.add(u);
    for (const c of sp.categories) categoriesSet.add(c);
  }

  const items: LootItemSummaryDto[] = [];
  let zeroSpawnItems = 0;

  for (const entry of typesMap.values()) {
    if (entry.category) categoriesSet.add(entry.category);
    for (const u of entry.usages) usagesSet.add(u);
    for (const t of entry.tiers) tiersSet.add(t);

    const matchCount = countMatchingBuildings(entry, spawnPoints);
    if (entry.nominal > 0 && matchCount === 0 && spawnPoints.length > 0) {
      zeroSpawnItems++;
    }

    items.push({
      name: entry.name,
      nominal: entry.nominal,
      min: entry.min,
      category: entry.category,
      usages: entry.usages,
      tiers: entry.tiers,
      spawnPointCount: matchCount,
    });
  }

  items.sort((a, b) => a.name.localeCompare(b.name));

  return {
    categories: [...categoriesSet].sort((a, b) => a.localeCompare(b)),
    usages: [...usagesSet].sort((a, b) => a.localeCompare(b)),
    tiers: [...tiersSet].sort((a, b) => a.localeCompare(b)),
    items,
    zeroSpawnItems,
  };
}

function readMissionData(
  typesFiles: string[],
  protoPath: string,
  posPath: string,
  effectAreaPath: string,
): {
  typesMap: Map<string, ParsedTypeEntry>;
  spawnPoints: LootSpawnPointDto[];
  zones: LootEffectZoneDto[];
} {
  const typesMap = new Map<string, ParsedTypeEntry>();
  for (const tf of typesFiles) {
    const content = readOptionalUtf8(tf);
    if (content) parseTypesXml(content, typesMap);
  }

  const protoXml = readOptionalUtf8(protoPath);
  const posXml = readOptionalUtf8(posPath);
  const protos = protoXml ? parseMapGroupProtoXml(protoXml) : new Map<string, ProtoGroupInfo>();
  const spawnPoints = posXml && protos.size > 0 ? parseMapGroupPosXml(posXml, protos) : [];
  const effectJson = readOptionalUtf8(effectAreaPath);
  const zones = effectJson ? parseCfgEffectAreaJson(effectJson) : [];
  tagBuildingsInGasZones(spawnPoints, zones);
  return { typesMap, spawnPoints, zones };
}

export class WorldLootService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly db: DsmDatabase,
    private readonly mapPacks: MapPackService,
  ) {}

  getServerLootData(serverId: string): ServerLootMapResponseDto {
    const server = this.db.select().from(servers).where(eq(servers.id, serverId)).get();
    if (!server) {
      throw new ServiceError(404, 'SERVER_NOT_FOUND', `Server "${serverId}" not found.`);
    }

    const worldName = resolveServerWorldName(server);
    const matchedPack = this.mapPacks.findPackByWorldName(worldName);
    const missionDir = resolveServerMissionDir(server);

    if (!missionDir) {
      return {
        serverId,
        worldName,
        matchedMapId: matchedPack?.id ?? null,
        missionPath: server.missionPath ? path.basename(server.missionPath) : null,
        categories: [],
        usages: [],
        tiers: [],
        items: [],
        spawnPoints: [],
        zones: [],
        overlays: [],
        diagnostics: { typesFilesCount: 0, buildingsCount: 0, zeroSpawnItems: 0 },
      };
    }

    const typesFiles = discoverTypesFiles(missionDir);
    const protoPath = path.join(missionDir, 'mapgroupproto.xml');
    const posPath = path.join(missionDir, 'mapgrouppos.xml');
    const effectAreaPath = path.join(missionDir, 'cfgEffectArea.json');
    const signature = buildFilesSignature([...typesFiles, protoPath, posPath, effectAreaPath]);

    const cached = this.cache.get(serverId);
    if (cached && cached.signature === signature) {
      return { ...cached.result, matchedMapId: matchedPack?.id ?? null };
    }

    const { typesMap, spawnPoints, zones } = readMissionData(
      typesFiles,
      protoPath,
      posPath,
      effectAreaPath,
    );
    const summary = buildLootSummary(typesMap, spawnPoints);

    const result: Omit<ServerLootMapResponseDto, 'matchedMapId'> = {
      serverId,
      worldName,
      missionPath: path.basename(missionDir),
      categories: summary.categories,
      usages: summary.usages,
      tiers: summary.tiers,
      items: summary.items,
      spawnPoints,
      zones,
      overlays: [],
      diagnostics: {
        typesFilesCount: typesFiles.length,
        buildingsCount: spawnPoints.length,
        zeroSpawnItems: summary.zeroSpawnItems,
      },
    };

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(serverId, { signature, result });

    return { ...result, matchedMapId: matchedPack?.id ?? null };
  }
}
