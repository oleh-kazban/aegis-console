import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { SteamCmdCandidateDto, SteamCmdCandidateSource } from '@aegis/api-contracts';

import { pathExists } from './steam-fs';

export interface DetectSteamCmdOptions {
  managedDir: string;
  platform?: NodeJS.Platform;
  envPath?: string;
  libraryVdfPaths?: string[];
  defaultCandidates?: string[];
}

const VDF_PATH_LINE = /"path"\s+"([^"]+)"/gi;

/** Extracts library root paths from Valve's `libraryfolders.vdf` text. */
export function parseLibraryFoldersVdf(content: string): string[] {
  const paths: string[] = [];
  for (const match of content.matchAll(VDF_PATH_LINE)) {
    const raw = match[1]?.replace(/\\\\/g, '\\').trim();
    if (raw) {
      paths.push(raw);
    }
  }
  return paths;
}

function defaultVdfLocations(platform: NodeJS.Platform): string[] {
  if (platform === 'win32') {
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    return [path.win32.join(programFilesX86, 'Steam', 'steamapps', 'libraryfolders.vdf')];
  }
  const home = os.homedir();
  return [
    path.posix.join(home, '.local', 'share', 'Steam', 'steamapps', 'libraryfolders.vdf'),
    path.posix.join(home, '.steam', 'steam', 'steamapps', 'libraryfolders.vdf'),
  ];
}

function defaultBinaryLocations(platform: NodeJS.Platform): string[] {
  if (platform === 'win32') {
    return ['C:\\steamcmd\\steamcmd.exe', 'D:\\steamcmd\\steamcmd.exe'];
  }
  return ['/usr/games/steamcmd', '/usr/local/bin/steamcmd', '/opt/steamcmd/steamcmd.sh'];
}

function binaryNamesForPlatform(platform: NodeJS.Platform): readonly string[] {
  return platform === 'win32' ? ['steamcmd.exe'] : ['steamcmd', 'steamcmd.sh'];
}

async function isExecutableFile(filePath: string, platform: NodeJS.Platform): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) return false;
    if (platform === 'win32') return true;
    await fs.promises.access(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

interface CandidateProbe {
  filePath: string;
  source: SteamCmdCandidateSource;
}

async function collectSteamLibraryProbes(
  vdfLocations: readonly string[],
  binaryNames: readonly string[],
  pathImpl: typeof path.win32 | typeof path.posix,
): Promise<CandidateProbe[]> {
  const probes: CandidateProbe[] = [];
  for (const vdfPath of vdfLocations) {
    try {
      if (!(await pathExists(vdfPath))) continue;
      const content = await fs.promises.readFile(vdfPath, 'utf8');
      for (const libRoot of parseLibraryFoldersVdf(content)) {
        for (const name of binaryNames) {
          probes.push({
            filePath: pathImpl.join(libRoot, 'steamapps', 'common', 'SteamCMD', name),
            source: 'steam_library',
          });
        }
      }
    } catch {
      // Unreadable VDF is skipped silently.
    }
  }
  return probes;
}

async function resolveProbeCandidate(
  probe: CandidateProbe,
  platform: NodeJS.Platform,
  pathImpl: typeof path.win32 | typeof path.posix,
  seen: Set<string>,
): Promise<SteamCmdCandidateDto | null> {
  const normalized = pathImpl.resolve(probe.filePath);
  const dedupeKey = platform === 'win32' ? normalized.toLowerCase() : normalized;
  if (seen.has(dedupeKey) || !(await pathExists(normalized))) return null;

  try {
    if (!(await fs.promises.stat(normalized)).isFile()) return null;
  } catch {
    return null;
  }

  seen.add(dedupeKey);
  return {
    path: normalized,
    source: probe.source,
    executable: await isExecutableFile(normalized, platform),
  };
}

/**
 * Probes standard host locations for SteamCMD binaries and returns ranked, deduplicated candidates
 * (`managed` -> `path` -> `default` -> `steam_library`, executable candidates first).
 */
export async function detectSteamCmdCandidates(
  options: DetectSteamCmdOptions,
): Promise<SteamCmdCandidateDto[]> {
  const platform = options.platform ?? process.platform;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const binaryNames = binaryNamesForPlatform(platform);

  const envDirs = (options.envPath ?? process.env.PATH ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .map(dir => dir.trim())
    .filter(Boolean);

  const probes: CandidateProbe[] = [
    ...binaryNames.map(name => ({
      filePath: pathImpl.join(options.managedDir, name),
      source: 'managed' as const,
    })),
    ...envDirs.flatMap(dir =>
      binaryNames.map(name => ({ filePath: pathImpl.join(dir, name), source: 'path' as const })),
    ),
    ...(options.defaultCandidates ?? defaultBinaryLocations(platform)).map(loc => ({
      filePath: loc,
      source: 'default' as const,
    })),
    ...(await collectSteamLibraryProbes(
      options.libraryVdfPaths ?? defaultVdfLocations(platform),
      binaryNames,
      pathImpl,
    )),
  ];

  const seen = new Set<string>();
  const results: SteamCmdCandidateDto[] = [];
  for (const probe of probes) {
    const candidate = await resolveProbeCandidate(probe, platform, pathImpl, seen);
    if (candidate) results.push(candidate);
  }

  return results.sort((a, b) => Number(b.executable) - Number(a.executable));
}
