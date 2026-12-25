import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { ServiceError } from '@aegis/module-api/server';

import {
  MAP_LAYER_ID_REGEX,
  MAP_PACK_ID_REGEX,
  type MapLandmarkDto,
  mapLandmarkSchema,
  type MapPackImportResponseDto,
  type MapPackManifestDto,
  mapPackManifestSchema,
} from '../contracts';

import { TILE_ENTRY_RE, unzipAndNormalizeEntries } from './map-pack-zip';

const landmarksArraySchema = z.array(mapLandmarkSchema);

export interface ReadTileRequest {
  mapId: string;
  layer: string;
  z: number;
  x: number;
  y: number;
}

function isContainedIn(rootDir: string, targetPath: string): boolean {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function parseManifestEntry(bytes: Uint8Array | undefined): MapPackManifestDto {
  if (!bytes) {
    throw new ServiceError(400, 'MAP_PACK_INVALID', 'Map pack archive is missing manifest.json.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new ServiceError(400, 'MAP_PACK_INVALID', 'manifest.json is not valid JSON.');
  }
  const parsed = mapPackManifestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(
      400,
      'MAP_PACK_INVALID',
      `Invalid manifest.json: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
    );
  }
  return parsed.data;
}

function parseLandmarksEntry(bytes: Uint8Array | undefined): MapLandmarkDto[] {
  if (!bytes) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new ServiceError(400, 'MAP_PACK_INVALID', 'landmarks.json is not valid JSON.');
  }
  const parsed = landmarksArraySchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(400, 'MAP_PACK_INVALID', 'landmarks.json failed validation.');
  }
  return parsed.data;
}

function collectAllowedTileEntries(
  normalizedMap: Map<string, Uint8Array>,
  manifest: MapPackManifestDto,
): { relPath: string; data: Uint8Array }[] {
  const allowedLayers = new Set(manifest.layers.map(l => l.id));
  const tileEntries: { relPath: string; data: Uint8Array }[] = [];

  for (const [relPath, data] of normalizedMap.entries()) {
    const match = TILE_ENTRY_RE.exec(relPath);
    if (!match) continue;
    const layerId = match[1];
    const zCoord = Number(match[2]);
    if (allowedLayers.has(layerId) && zCoord >= manifest.minZoom && zCoord <= manifest.maxZoom) {
      tileEntries.push({ relPath, data });
    }
  }

  if (tileEntries.length === 0) {
    throw new ServiceError(
      400,
      'MAP_PACK_INVALID',
      'Map pack archive does not contain any WebP tiles matching manifest.json layers.',
    );
  }
  return tileEntries;
}

function isValidTileRequest(req: ReadTileRequest): boolean {
  return (
    MAP_PACK_ID_REGEX.test(req.mapId) &&
    MAP_LAYER_ID_REGEX.test(req.layer) &&
    Number.isInteger(req.z) &&
    Number.isInteger(req.x) &&
    Number.isInteger(req.y) &&
    req.z >= 0 &&
    req.z <= 10 &&
    req.x >= 0 &&
    req.y >= 0
  );
}

/** Best effort: the pack change is already done, and dot-prefixed leftovers are never listed. */
function removeLeftover(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows can hold a file open (EBUSY/EPERM).
  }
}

/**
 * Manages imported DayZ Map Pack archives on disk under `<dataDir>/maps/<mapId>/`.
 */
export class MapPackService {
  private readonly mapsRootDir: string;

  constructor(mapsRootDir: string) {
    this.mapsRootDir = path.resolve(mapsRootDir);
  }

  listPacks(): MapPackManifestDto[] {
    if (!existsSync(this.mapsRootDir)) return [];

    const packs: MapPackManifestDto[] = [];
    for (const entry of readdirSync(this.mapsRootDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !MAP_PACK_ID_REGEX.test(entry.name)) continue;
      const manifestPath = path.join(this.mapsRootDir, entry.name, 'manifest.json');
      if (!existsSync(manifestPath)) continue;
      try {
        const parsed = mapPackManifestSchema.safeParse(
          JSON.parse(readFileSync(manifestPath, 'utf8')),
        );
        if (parsed.success && parsed.data.id === entry.name) {
          packs.push(parsed.data);
        }
      } catch {
        // Ignore corrupted packs on listing rather than failing the whole catalog.
      }
    }

    return packs.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  findPackByWorldName(worldName: string | null): MapPackManifestDto | null {
    if (!worldName) return null;
    const needle = worldName.trim().toLowerCase();
    if (needle.length === 0) return null;
    return (
      this.listPacks().find(
        pack =>
          pack.id.toLowerCase() === needle ||
          pack.worldNames.some(candidate => candidate.toLowerCase() === needle),
      ) ?? null
    );
  }

  getPack(mapId: string): MapPackManifestDto {
    const packDir = this.resolvePackDir(mapId);
    const manifestPath = path.join(packDir, 'manifest.json');
    if (!existsSync(manifestPath)) {
      throw new ServiceError(404, 'MAP_PACK_NOT_FOUND', `Map pack "${mapId}" was not found.`);
    }
    try {
      const parsed = mapPackManifestSchema.safeParse(
        JSON.parse(readFileSync(manifestPath, 'utf8')),
      );
      if (!parsed.success) {
        throw new ServiceError(404, 'MAP_PACK_NOT_FOUND', `Map pack "${mapId}" is invalid.`);
      }
      return parsed.data;
    } catch (err) {
      if (err instanceof ServiceError) throw err;
      throw new ServiceError(404, 'MAP_PACK_NOT_FOUND', `Map pack "${mapId}" could not be read.`);
    }
  }

  getLandmarks(mapId: string): MapLandmarkDto[] {
    this.getPack(mapId);
    const landmarksPath = path.join(this.resolvePackDir(mapId), 'landmarks.json');
    if (!existsSync(landmarksPath)) return [];
    try {
      const parsed = landmarksArraySchema.safeParse(
        JSON.parse(readFileSync(landmarksPath, 'utf8')),
      );
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  }

  readTile(req: ReadTileRequest): Buffer {
    if (!isValidTileRequest(req)) {
      throw new ServiceError(404, 'MAP_TILE_NOT_FOUND', 'Map tile coordinates are invalid.');
    }

    const packDir = this.resolvePackDir(req.mapId);
    const tilePath = path.join(
      packDir,
      'tiles',
      req.layer,
      String(req.z),
      String(req.x),
      `${req.y}.webp`,
    );
    if (!isContainedIn(packDir, tilePath) || !existsSync(tilePath)) {
      throw new ServiceError(404, 'MAP_TILE_NOT_FOUND', 'Requested map tile does not exist.');
    }
    return readFileSync(tilePath);
  }

  deletePack(mapId: string): void {
    const packDir = this.resolvePackDir(mapId);
    if (!existsSync(packDir)) {
      throw new ServiceError(404, 'MAP_PACK_NOT_FOUND', `Map pack "${mapId}" was not found.`);
    }
    const trashDir = path.join(this.mapsRootDir, `.deleted-${mapId}-${randomUUID()}`);
    renameSync(packDir, trashDir);
    removeLeftover(trashDir);
  }

  importPackZip(zipBuffer: Buffer): MapPackImportResponseDto {
    const normalizedMap = unzipAndNormalizeEntries(zipBuffer);
    const parsedManifest = parseManifestEntry(normalizedMap.get('manifest.json'));
    // Tile URLs carry generatedAt as the cache-bust version, so every import stamps a fresh one.
    const manifest: MapPackManifestDto = {
      ...parsedManifest,
      generatedAt: new Date().toISOString(),
    };
    const landmarks = parseLandmarksEntry(normalizedMap.get('landmarks.json'));
    const tileEntries = collectAllowedTileEntries(normalizedMap, manifest);

    mkdirSync(this.mapsRootDir, { recursive: true });
    // Dot-prefixed names never match MAP_PACK_ID_REGEX, so leftovers are not listed or served.
    const stagingDir = path.join(this.mapsRootDir, `.staging-${manifest.id}-${randomUUID()}`);
    const backupDir = path.join(this.mapsRootDir, `.backup-${manifest.id}-${randomUUID()}`);
    const finalDir = this.resolvePackDir(manifest.id);
    let movedAside = false;

    try {
      this.writeStagingPack(stagingDir, manifest, landmarks, tileEntries);
      if (existsSync(finalDir)) {
        renameSync(finalDir, backupDir);
        movedAside = true;
      }
      renameSync(stagingDir, finalDir);
    } catch (err) {
      removeLeftover(stagingDir);
      if (movedAside) {
        rmSync(finalDir, { recursive: true, force: true });
        renameSync(backupDir, finalDir);
      }
      throw err;
    }
    if (movedAside) removeLeftover(backupDir);

    return {
      map: manifest,
      landmarksCount: landmarks.length,
      tilesCount: tileEntries.length,
    };
  }

  private writeStagingPack(
    stagingDir: string,
    manifest: MapPackManifestDto,
    landmarks: MapLandmarkDto[],
    tileEntries: { relPath: string; data: Uint8Array }[],
  ): void {
    mkdirSync(stagingDir, { recursive: true });
    writeFileSync(
      path.join(stagingDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    if (landmarks.length > 0) {
      writeFileSync(
        path.join(stagingDir, 'landmarks.json'),
        `${JSON.stringify(landmarks, null, 2)}\n`,
        'utf8',
      );
    }

    for (const tile of tileEntries) {
      const outPath = path.join(stagingDir, ...tile.relPath.split('/'));
      /* v8 ignore if -- @preserve: unreachable, TILE_ENTRY_RE admits no dot or empty segments */
      if (!isContainedIn(stagingDir, outPath)) {
        throw new ServiceError(400, 'MAP_PACK_INVALID', 'Tile path escaped staging directory.');
      }
      mkdirSync(path.dirname(outPath), { recursive: true });
      writeFileSync(outPath, tile.data);
    }
  }

  private resolvePackDir(mapId: string): string {
    if (!MAP_PACK_ID_REGEX.test(mapId)) {
      throw new ServiceError(404, 'MAP_PACK_NOT_FOUND', `Invalid map pack id "${mapId}".`);
    }
    const candidate = path.join(this.mapsRootDir, mapId);
    /* v8 ignore if -- @preserve: unreachable, MAP_PACK_ID_REGEX admits no dots or separators */
    if (!isContainedIn(this.mapsRootDir, candidate)) {
      throw new ServiceError(404, 'MAP_PACK_NOT_FOUND', `Invalid map pack id "${mapId}".`);
    }
    return candidate;
  }
}
