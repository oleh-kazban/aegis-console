import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  findPathViolation,
  PATH_VIOLATION_MESSAGES,
  STEAM_STORAGE_MIN_FREE_BYTES,
} from '@aegis/api-contracts';

import { isHostAbsolutePath } from '../server/server-path-safety';

import { nearestExisting, pathExists } from './steam-fs';

const HOST_NAMES: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'Windows',
  darwin: 'macOS',
  linux: 'Linux',
};

export interface PathValidationResult {
  valid: boolean;
  errorCode?:
    | 'STORAGE_PATH_INVALID'
    | 'STORAGE_PATH_NOT_WRITABLE'
    | 'INVALID_STEAMCMD_PATH'
    | 'INSUFFICIENT_STORAGE_SPACE';
  message?: string;
  freeBytes?: number;
}

export class SteamPathService {
  /**
   * Enforces that a path is lexical, absolute, and contains no directory traversal sequences.
   */
  public validateLexicalPath(targetPath: string): { valid: boolean; message?: string } {
    if (!targetPath || typeof targetPath !== 'string') {
      return { valid: false, message: 'Path must be a non-empty string.' };
    }
    const trimmed = targetPath.trim();
    const violation = findPathViolation(trimmed);
    if (violation) {
      return { valid: false, message: `${PATH_VIOLATION_MESSAGES[violation]}.` };
    }
    // Read the platform per call: a Windows-style path on Linux would resolve under the working directory.
    const platform = process.platform;
    if (!isHostAbsolutePath(trimmed, platform)) {
      const host = HOST_NAMES[platform] ?? 'Linux';
      return { valid: false, message: `Path must be an absolute path for this host (${host}).` };
    }
    return { valid: true };
  }

  /**
   * Validates that SteamCMD executable exists and is runnable.
   */
  public async validateSteamCmdPath(cmdPath: string): Promise<PathValidationResult> {
    const lexical = this.validateLexicalPath(cmdPath);
    if (!lexical.valid) {
      return {
        valid: false,
        errorCode: 'STORAGE_PATH_INVALID',
        message: lexical.message,
      };
    }

    const resolved = path.resolve(cmdPath.trim());
    if (!(await pathExists(resolved))) {
      return {
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: `SteamCMD path does not exist: '${resolved}'`,
      };
    }

    try {
      const stat = await fs.promises.stat(resolved);
      if (stat.isDirectory()) {
        const winExe = path.join(resolved, 'steamcmd.exe');
        const shExe = path.join(resolved, 'steamcmd.sh');
        if (!(await pathExists(winExe)) && !(await pathExists(shExe))) {
          return {
            valid: false,
            errorCode: 'INVALID_STEAMCMD_PATH',
            message: `Directory '${resolved}' does not contain steamcmd.exe or steamcmd.sh`,
          };
        }
      } else {
        if (process.platform !== 'win32') {
          try {
            await fs.promises.access(resolved, fs.constants.X_OK);
          } catch {
            // access() with X_OK fails only for a missing execute bit; the message says so.
            return {
              valid: false,
              errorCode: 'INVALID_STEAMCMD_PATH',
              message: `SteamCMD binary '${resolved}' lacks execution permissions`,
            };
          }
        }
      }
    } catch (err) {
      return {
        valid: false,
        errorCode: 'INVALID_STEAMCMD_PATH',
        message: `Failed to inspect SteamCMD path: ${(err as Error).message}`,
      };
    }

    return { valid: true };
  }

  /**
   * Validates that storage path exists or is creatable, writable, and has sufficient capacity.
   */
  public async validateStoragePath(targetPath: string): Promise<PathValidationResult> {
    const lexical = this.validateLexicalPath(targetPath);
    if (!lexical.valid) {
      return {
        valid: false,
        errorCode: 'STORAGE_PATH_INVALID',
        message: lexical.message,
      };
    }

    const resolved = path.resolve(targetPath.trim());

    // If path does not exist, find nearest existing ancestor to test write/capacity
    const probeDir = await nearestExisting(resolved);

    if (!(await pathExists(probeDir))) {
      return {
        valid: false,
        errorCode: 'STORAGE_PATH_NOT_WRITABLE',
        message: `Path root is not accessible: '${resolved}'`,
      };
    }

    // Test write permission by creating and removing a transient probe file
    const randomSuffix = crypto.randomBytes(4).toString('hex');
    const probeFile = path.join(probeDir, `.dsm_probe_${Date.now()}_${randomSuffix}.tmp`);
    try {
      await fs.promises.writeFile(probeFile, 'DSM_WRITE_PROBE', { flag: 'wx', mode: 0o600 });
      await fs.promises.unlink(probeFile);
    } catch (err) {
      return {
        valid: false,
        errorCode: 'STORAGE_PATH_NOT_WRITABLE',
        message: `Target path '${resolved}' is not writable: ${(err as Error).message}`,
      };
    }

    // Query volume disk space
    const freeBytes = await this.getAvailableDiskSpace(probeDir);
    if (freeBytes !== undefined && freeBytes < STEAM_STORAGE_MIN_FREE_BYTES) {
      return {
        valid: false,
        errorCode: 'INSUFFICIENT_STORAGE_SPACE',
        message: `Target path '${resolved}' has insufficient free disk space (${(freeBytes / (1024 * 1024)).toFixed(0)}MB free, min ${STEAM_STORAGE_MIN_FREE_BYTES / 1024 ** 3}GB required)`,
        freeBytes,
      };
    }

    return { valid: true, freeBytes };
  }

  /**
   * Queries available free disk space on the partition containing the target directory.
   */
  public async getAvailableDiskSpace(targetPath: string | null): Promise<number | undefined> {
    if (!targetPath || !isHostAbsolutePath(targetPath, process.platform)) return undefined;
    const probeDir = await nearestExisting(path.resolve(targetPath));

    try {
      if (typeof fs.promises.statfs === 'function') {
        const stats = await fs.promises.statfs(probeDir);
        return Number(stats.bavail) * Number(stats.bsize);
      }
    } catch {
      // statfs unsupported or failed on this volume: fall through to "unknown".
    }

    // statfs is not available here: report "unknown" instead of a made-up value.
    return undefined;
  }

  /**
   * Queries volume capacity (total and free bytes) on the partition containing the target directory.
   */
  public async getVolumeCapacity(
    targetPath: string | null,
  ): Promise<{ totalBytes: number; freeBytes: number } | null> {
    if (!targetPath || !isHostAbsolutePath(targetPath, process.platform)) return null;
    const probeDir = await nearestExisting(path.resolve(targetPath));

    try {
      if (typeof fs.promises.statfs === 'function') {
        const stats = await fs.promises.statfs(probeDir);
        const totalBytes = Number(stats.blocks) * Number(stats.bsize);
        const freeBytes = Number(stats.bavail) * Number(stats.bsize);
        return { totalBytes, freeBytes };
      }
    } catch {
      // statfs unsupported or failed on this volume: capacity is unknown (null).
    }
    return null;
  }
}

export const steamPathService = new SteamPathService();
