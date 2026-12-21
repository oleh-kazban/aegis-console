import { unzipSync } from 'fflate';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import { isPathContainedWithin } from '../server/server-path-safety';
import { ServiceError } from '../service-error';

const STEAMCMD_URLS: Readonly<Record<'win32' | 'linux', string>> = {
  win32: 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip',
  linux: 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz',
};

const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const TAR_BLOCK_SIZE = 512;

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

export interface InstallSteamCmdOptions {
  targetDir: string;
  platform?: NodeJS.Platform;
  fetchFn?: FetchLike;
}

function assertSafeEntryPath(
  entryName: string,
  destDirReal: string,
  platform: NodeJS.Platform,
): string {
  const cleaned = entryName.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned || cleaned.startsWith('/') || cleaned.includes('\0')) {
    throw new ServiceError(
      502,
      'STEAMCMD_INSTALL_FAILED',
      `Archive contains unsafe entry path: '${entryName}'.`,
    );
  }
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.some(seg => seg === '..')) {
    throw new ServiceError(
      502,
      'STEAMCMD_INSTALL_FAILED',
      `Archive contains directory traversal entry: '${entryName}'.`,
    );
  }
  const resolved = path.resolve(destDirReal, ...segments);
  if (!isPathContainedWithin(resolved, destDirReal, platform, false)) {
    throw new ServiceError(
      502,
      'STEAMCMD_INSTALL_FAILED',
      `Archive entry escapes target directory: '${entryName}'.`,
    );
  }
  return resolved;
}

/** Extracts a ZIP archive into `destDir` with strict zip-slip containment checks. */
export function extractZipSafely(
  archive: Uint8Array,
  destDir: string,
  platform: NodeJS.Platform = process.platform,
): void {
  const destReal = fs.realpathSync(destDir);
  const entries = unzipSync(archive);
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('/')) continue;
    const outPath = assertSafeEntryPath(name, destReal, platform);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
  }
}

function readTarString(buf: Buffer, start: number, length: number): string {
  const slice = buf.subarray(start, start + length);
  const nul = slice.indexOf(0);
  return slice.subarray(0, nul === -1 ? length : nul).toString('utf8');
}

/**
 * Extracts a gzipped POSIX/ustar tar archive into `destDir` without spawning external `tar`.
 * Refuses symlinks, device nodes, and path traversal entries.
 */
export function extractTarGzSafely(
  archive: Uint8Array,
  destDir: string,
  platform: NodeJS.Platform = process.platform,
): void {
  const tar = zlib.gunzipSync(archive);
  const destReal = fs.realpathSync(destDir);
  let offset = 0;

  while (offset + TAR_BLOCK_SIZE <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_SIZE);
    offset += TAR_BLOCK_SIZE;

    // Two consecutive zero blocks mark end of archive.
    if (header.every(byte => byte === 0)) {
      break;
    }

    const rawName = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fullName = prefix ? `${prefix}/${rawName}` : rawName;
    const sizeOctal = readTarString(header, 124, 12).trim();
    const size = sizeOctal ? Number.parseInt(sizeOctal, 8) : 0;
    const typeFlag = header[156];

    if (!Number.isFinite(size) || size < 0 || offset + size > tar.length) {
      throw new ServiceError(502, 'STEAMCMD_INSTALL_FAILED', 'Corrupted SteamCMD tar archive.');
    }

    const fileData = tar.subarray(offset, offset + size);
    const paddedBlocks = Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    offset += paddedBlocks;

    // Type '5' (directory) is created implicitly on file writes; '0' or 0 is regular file.
    if (typeFlag === 0x35) {
      continue;
    }
    if (typeFlag !== 0x30 && typeFlag !== 0) {
      throw new ServiceError(
        502,
        'STEAMCMD_INSTALL_FAILED',
        `Unsupported tar entry type (${String.fromCharCode(typeFlag)}) in SteamCMD archive.`,
      );
    }

    const outPath = assertSafeEntryPath(fullName, destReal, platform);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, fileData);
  }
}

async function downloadArchive(url: string, fetchFn: FetchLike): Promise<Uint8Array> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, { signal: controller.signal });
    if (!response.ok) {
      throw new ServiceError(
        502,
        'STEAMCMD_INSTALL_FAILED',
        `Failed to download SteamCMD archive (HTTP ${response.status} ${response.statusText}).`,
      );
    }
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_ARCHIVE_BYTES) {
      throw new ServiceError(
        502,
        'STEAMCMD_INSTALL_FAILED',
        `Downloaded SteamCMD archive size (${arrayBuffer.byteLength} bytes) is out of bounds.`,
      );
    }
    return new Uint8Array(arrayBuffer);
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    throw new ServiceError(
      502,
      'STEAMCMD_INSTALL_FAILED',
      `Failed to download SteamCMD archive: ${(err as Error).message}`,
    );
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Downloads Valve's official SteamCMD archive, extracts it atomically into `targetDir`,
 * ensures executable permissions on Linux, and returns the installed binary path.
 */
export async function installSteamCmd(options: InstallSteamCmdOptions): Promise<string> {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32' && platform !== 'linux') {
    throw new ServiceError(
      400,
      'STEAMCMD_INSTALL_FAILED',
      `Guided SteamCMD installation is only supported on Windows and Linux (current host: ${platform}).`,
    );
  }

  const bytes = await downloadArchive(STEAMCMD_URLS[platform], options.fetchFn ?? globalThis.fetch);
  const targetDir = path.resolve(options.targetDir);
  const parentDir = path.dirname(targetDir);
  fs.mkdirSync(parentDir, { recursive: true });

  const stagingDir = path.join(parentDir, `.steamcmd-staging-${crypto.randomUUID()}`);
  fs.mkdirSync(stagingDir, { recursive: true });

  try {
    if (platform === 'win32') {
      extractZipSafely(bytes, stagingDir, platform);
    } else {
      extractTarGzSafely(bytes, stagingDir, platform);
    }

    const expectedBinary = platform === 'win32' ? 'steamcmd.exe' : 'steamcmd.sh';
    const stagedBinary = path.join(stagingDir, expectedBinary);
    if (!fs.existsSync(stagedBinary)) {
      throw new ServiceError(
        502,
        'STEAMCMD_INSTALL_FAILED',
        `Extracted archive does not contain ${expectedBinary}.`,
      );
    }

    if (platform === 'linux') {
      fs.chmodSync(stagedBinary, 0o700);
      const linux32Bin = path.join(stagingDir, 'linux32', 'steamcmd');
      if (fs.existsSync(linux32Bin)) {
        fs.chmodSync(linux32Bin, 0o700);
      }
    }

    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
    fs.renameSync(stagingDir, targetDir);

    return path.join(targetDir, expectedBinary);
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    if (err instanceof ServiceError) throw err;
    throw new ServiceError(
      500,
      'STEAMCMD_INSTALL_FAILED',
      `Failed to extract SteamCMD archive: ${(err as Error).message}`,
    );
  }
}
