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
const MAX_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 10_000;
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
  /** Checked synchronously right before the swap; true refuses the install with 409. */
  isBusy?: () => boolean;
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
  if (
    platform === 'win32' &&
    (cleaned.includes(':') ||
      segments.some(seg => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(seg)))
  ) {
    throw new ServiceError(
      502,
      'STEAMCMD_INSTALL_FAILED',
      `Archive contains unsafe entry path: '${entryName}'.`,
    );
  }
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
  let count = 0;
  let total = 0;
  const entries = unzipSync(archive, {
    filter: file => {
      count += 1;
      total += file.originalSize;
      if (count > MAX_ARCHIVE_ENTRIES || total > MAX_UNCOMPRESSED_BYTES) {
        throw new ServiceError(
          502,
          'STEAMCMD_INSTALL_FAILED',
          'SteamCMD archive exceeds the extraction entry or size limit.',
        );
      }
      return true;
    },
  });
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('/')) continue;
    const outPath = assertSafeEntryPath(name, destReal, platform);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
  }
}

function readTarString(buf: Buffer, start: number, length: number, strict = false): string {
  const slice = buf.subarray(start, start + length);
  const nul = slice.indexOf(0);
  if (strict && nul !== -1 && slice.subarray(nul).some(byte => byte !== 0)) {
    throw new ServiceError(502, 'STEAMCMD_INSTALL_FAILED', 'Corrupted SteamCMD tar archive.');
  }
  return slice.subarray(0, nul === -1 ? length : nul).toString('utf8');
}

function parseTarHeader(header: Buffer): { fullName: string; size: number; typeFlag: number } {
  const rawName = readTarString(header, 0, 100, true);
  const prefix = readTarString(header, 345, 155, true);
  const sizeOctal = readTarString(header, 124, 12).trim();
  return {
    fullName: prefix ? `${prefix}/${rawName}` : rawName,
    size: sizeOctal ? Number.parseInt(sizeOctal, 8) : 0,
    typeFlag: header[156],
  };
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
  let tar: Buffer;
  try {
    tar = zlib.gunzipSync(archive, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ERR_BUFFER_TOO_LARGE') throw err;
    throw new ServiceError(
      502,
      'STEAMCMD_INSTALL_FAILED',
      'SteamCMD tar archive exceeds the extraction size limit.',
    );
  }
  const destReal = fs.realpathSync(destDir);
  let offset = 0;
  let entryCount = 0;

  while (offset + TAR_BLOCK_SIZE <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_SIZE);
    offset += TAR_BLOCK_SIZE;

    // Two consecutive zero blocks mark end of archive.
    if (header.every(byte => byte === 0)) {
      break;
    }

    entryCount += 1;
    if (entryCount > MAX_ARCHIVE_ENTRIES) {
      throw new ServiceError(
        502,
        'STEAMCMD_INSTALL_FAILED',
        'SteamCMD archive exceeds the extraction entry or size limit.',
      );
    }
    const { fullName, size, typeFlag } = parseTarHeader(header);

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

/** Moves the old target aside, renames staging in, then deletes the old one; restores it if the rename fails. */
function swapDirectory(stagingDir: string, targetDir: string): void {
  const hadOld = fs.existsSync(targetDir);
  const asideDir = `${targetDir}.old-${crypto.randomUUID()}`;
  if (hadOld) {
    fs.renameSync(targetDir, asideDir);
  }
  try {
    fs.renameSync(stagingDir, targetDir);
  } catch (err) {
    if (hadOld) {
      fs.renameSync(asideDir, targetDir);
    }
    throw err;
  }
  if (hadOld) {
    // Best effort: a leftover folder next to the target is harmless.
    try {
      fs.rmSync(asideDir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // The swap already succeeded; a locked old folder (EBUSY) must not fail the install.
    }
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

    /* v8 ignore if -- @preserve: linux-only chmod, not reachable on a win32 host because path containment is platform-specific */
    if (platform === 'linux') {
      fs.chmodSync(stagedBinary, 0o700);
      const linux32Bin = path.join(stagingDir, 'linux32', 'steamcmd');
      if (fs.existsSync(linux32Bin)) {
        fs.chmodSync(linux32Bin, 0o700);
      }
    }

    // Synchronous from this check to the swap: nothing can start SteamCMD in between.
    if (options.isBusy?.()) {
      throw new ServiceError(
        409,
        'TASK_CONCURRENCY_CONFLICT',
        'SteamCMD became busy during the download. Try the install again.',
      );
    }
    swapDirectory(stagingDir, targetDir);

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
