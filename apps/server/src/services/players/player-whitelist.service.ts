import fs from 'node:fs';
import path from 'node:path';

import {
  type AddWhitelistEntriesRequestDto,
  type AddWhitelistEntriesResponseDto,
  type RemoveWhitelistEntryResponseDto,
  type ServerWhitelistEntryDto,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';
import {
  addWhitelistEntries,
  classifyWhitelistId,
  parseServerConfig,
  parseWhitelistFile,
  readIntegerSetting,
  removeWhitelistEntry,
  SERVER_CONFIG_FILENAME,
} from '@aegis/dayz-config';

import { writeFileAtomically } from '../server/config-atomic-writer';
import { appendToGameFile, decodeGameText, readGameFile } from '../server/game-file';
import { resolveInstallRoot } from '../server/server-dz-config.service';
import { safeLstat } from '../server/server-path-safety';

import { uidFromSteam64 } from './player-identity';
import { PlayerModerationError } from './player-moderation.service';

const WHITELIST_FILENAME = 'whitelist.txt';

export interface PlayerWhitelistServiceOptions {
  backupRootDir: string;
  platform?: NodeJS.Platform;
}

/**
 * Atomic, comment-preserving DayZ `whitelist.txt` management (DSM-00204).
 * Reads `<installPath>/serverDZ.cfg` to report whether `enableWhitelist = 1` is active.
 */
export class PlayerWhitelistService {
  private readonly backupRootDir: string;
  private readonly platform: NodeJS.Platform;

  constructor(options: PlayerWhitelistServiceOptions) {
    this.backupRootDir = options.backupRootDir;
    this.platform = options.platform ?? process.platform;
  }

  /** `entries: null` when `whitelist.txt` cannot be read; the flag is read on its own. */
  list(server: Server): {
    entries: ServerWhitelistEntryDto[] | null;
    enableWhitelist: boolean | null;
  } {
    const installReal = resolveInstallRoot(server.installPath, this.platform);
    const enableWhitelist = this.readEnableWhitelistFlag(installReal);
    const whitelistPath = path.join(installReal, WHITELIST_FILENAME);

    try {
      const raw = readGameFile(whitelistPath, WHITELIST_FILENAME);
      const entries = parseWhitelistFile(raw ?? '').map(entry => ({
        ...entry,
        comment: decodeGameText(entry.comment),
      }));
      return { entries, enableWhitelist };
    } catch {
      return { entries: null, enableWhitelist };
    }
  }

  addEntries(server: Server, dto: AddWhitelistEntriesRequestDto): AddWhitelistEntriesResponseDto {
    const installReal = resolveInstallRoot(server.installPath, this.platform);
    const whitelistPath = path.join(installReal, WHITELIST_FILENAME);
    const existingContent = readGameFile(whitelistPath, WHITELIST_FILENAME) ?? '';

    const result = addWhitelistEntries(existingContent, dto.entries);

    if (dto.entries.length === 1 && result.added.length === 0) {
      throw new PlayerModerationError(
        409,
        'WHITELIST_ENTRY_EXISTS',
        `Player '${dto.entries[0]?.id}' is already on the whitelist.`,
      );
    }

    if (result.added.length > 0) {
      writeFileAtomically({
        targetPath: whitelistPath,
        content: appendToGameFile(result.base, result.append),
        serverId: server.id,
        fileName: WHITELIST_FILENAME,
        backupRootDir: this.backupRootDir,
        platform: this.platform,
      });
    }

    return { added: result.added, skipped: result.skipped };
  }

  removeEntry(server: Server, playerId: string): RemoveWhitelistEntryResponseDto {
    const installReal = resolveInstallRoot(server.installPath, this.platform);
    const whitelistPath = path.join(installReal, WHITELIST_FILENAME);

    const existingContent = readGameFile(whitelistPath, WHITELIST_FILENAME);
    // A player can be listed by Steam64, by the UID derived from it, or both: all of it goes.
    const ids =
      classifyWhitelistId(playerId)?.idType === 'steam64'
        ? [playerId, uidFromSteam64(playerId)]
        : [playerId];
    let content = existingContent ?? '';
    let removed = false;
    for (const id of ids) {
      const result = removeWhitelistEntry(content, id);
      content = result.content;
      removed ||= result.removed;
    }
    if (!removed) {
      throw new PlayerModerationError(
        404,
        'WHITELIST_ENTRY_NOT_FOUND',
        'Whitelist entry was not found.',
      );
    }

    writeFileAtomically({
      targetPath: whitelistPath,
      content: Buffer.from(content, 'latin1'),
      serverId: server.id,
      fileName: WHITELIST_FILENAME,
      backupRootDir: this.backupRootDir,
      platform: this.platform,
    });

    return { removed: true, playerId };
  }

  private readEnableWhitelistFlag(installReal: string): boolean | null {
    const cfgPath = path.join(installReal, SERVER_CONFIG_FILENAME);
    const lstat = safeLstat(cfgPath);
    if (!lstat.exists || lstat.stat.isSymbolicLink() || !lstat.stat.isFile()) {
      return null;
    }
    try {
      const raw = fs.readFileSync(cfgPath, 'utf8');
      const { document } = parseServerConfig(raw);
      return readIntegerSetting(document.entries, 'enableWhitelist') === 1;
    } catch {
      return null;
    }
  }
}
