import path from 'node:path';

import {
  type ApiErrorCode,
  type BanPlayerResponseDto,
  type BanReloadDto,
  type CreateServerBanRequestDto,
  type CreateServerBanResponseDto,
  type KickPlayerResponseDto,
  type RemoveServerBanResponseDto,
  SERVER_PLAYERS_UNAVAILABLE_REASON as REASON,
  SERVER_STATUS,
  type ServerBanDto,
  type ServerPlayersUnavailableReason,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';
import {
  type BattlEyeBanEntry,
  classifyBanTarget,
  formatBanCommand,
  formatBanLine,
  formatKickCommand,
  parseBansFile,
  parsePlayersResponse,
  planBanAdd,
  removeBanLines,
} from '@aegis/rcon';

import {
  ensureBattlEyeDirectory,
  resolveBattlEyeDirectory,
} from '../server/battleye-config.service';
import { writeFileAtomically } from '../server/config-atomic-writer';
import { appendToGameFile, decodeGameText, readGameFile } from '../server/game-file';
import { RCON_SAY_ALL_COMMAND } from '../server/server-lifecycle.service';

import type { PlayerListService } from './player-list.service';

const BANS_FILENAME = 'bans.txt';

export class PlayerModerationError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly errorCode: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PlayerModerationError';
  }
}

/** A slot and the player the operator saw in it. */
export interface SlotPlayer {
  slot: number;
  guid: string;
}

export interface PlayerModerationServiceOptions {
  playerList: PlayerListService;
  backupRootDir: string;
  platform?: NodeJS.Platform;
  now?: () => number;
}

function mapUnavailableReason(reason: ServerPlayersUnavailableReason): PlayerModerationError {
  switch (reason) {
    case REASON.NOT_RUNNING:
      return new PlayerModerationError(
        409,
        'SERVER_NOT_RUNNING',
        'Server must be running to execute live player moderation commands.',
      );
    case REASON.NOT_CONFIGURED:
    case REASON.SECRET_UNAVAILABLE:
      return new PlayerModerationError(
        409,
        'SERVER_RCON_NOT_CONFIGURED',
        'RCON password is not configured for this server.',
      );
    case REASON.LOGIN_FAILED:
      return new PlayerModerationError(
        502,
        'SERVER_RCON_LOGIN_FAILED',
        'BattlEye RCON rejected the configured password.',
      );
    default:
      return new PlayerModerationError(
        502,
        'SERVER_RCON_UNREACHABLE',
        'BattlEye RCON did not respond to the moderation command.',
      );
  }
}

function toBanDto(entry: BattlEyeBanEntry): ServerBanDto {
  return {
    target: entry.target,
    targetType: entry.targetType,
    expiresAt:
      entry.expiresAtSec === null ? null : new Date(entry.expiresAtSec * 1_000).toISOString(),
    reason: decodeGameText(entry.reason),
  };
}

/**
 * Live RCON player moderation (kick, ban) and offline-capable BattlEye `bans.txt` management
 * (DSM-00197, DSM-00198, DSM-00199).
 */
export class PlayerModerationService {
  private readonly playerList: PlayerListService;
  private readonly backupRootDir: string;
  private readonly platform: NodeJS.Platform;
  private readonly now: () => number;

  constructor(options: PlayerModerationServiceOptions) {
    this.playerList = options.playerList;
    this.backupRootDir = options.backupRootDir;
    this.platform = options.platform ?? process.platform;
    this.now = options.now ?? Date.now;
  }

  /** `message` is already validated: one line, no control characters. */
  async broadcast(server: Server, message: string): Promise<void> {
    await this.runCommand(server, `${RCON_SAY_ALL_COMMAND} ${message}`);
  }

  async kickPlayer(
    server: Server,
    { slot, guid }: SlotPlayer,
    reason: string,
  ): Promise<KickPlayerResponseDto> {
    await this.runOnPlayer(server, { slot, guid }, formatKickCommand(slot, reason));
    return { kicked: true, slot, reason: reason.trim() };
  }

  async banPlayer(
    server: Server,
    { slot, guid }: SlotPlayer,
    durationMinutes: number,
    reason: string,
  ): Promise<BanPlayerResponseDto> {
    const command = formatBanCommand(slot, durationMinutes, reason);
    await this.runOnPlayer(server, { slot, guid }, command);
    return { banned: true, slot, durationMinutes, reason: reason.trim() };
  }

  /** Bans that are permanent or not yet expired; the first such line per target wins. */
  listActiveBans(server: Server): ServerBanDto[] {
    const battleyeDir = resolveBattlEyeDirectory(server, this.platform);
    const raw = battleyeDir
      ? readGameFile(path.join(battleyeDir, BANS_FILENAME), BANS_FILENAME)
      : null;
    if (raw === null) {
      return [];
    }
    const nowSec = this.now() / 1_000;
    const active = new Map<string, BattlEyeBanEntry>();
    for (const entry of parseBansFile(raw)) {
      const expired = entry.expiresAtSec !== null && entry.expiresAtSec <= nowSec;
      if (!expired && !active.has(entry.target)) {
        active.set(entry.target, entry);
      }
    }
    return [...active.values()].map(toBanDto);
  }

  async addBan(
    server: Server,
    input: CreateServerBanRequestDto,
  ): Promise<CreateServerBanResponseDto> {
    const classified = this.requireBanTarget(input.target);
    const battleyeDir = ensureBattlEyeDirectory(server, this.platform);
    const bansPath = path.join(battleyeDir, BANS_FILENAME);
    const nowSec = Math.floor(this.now() / 1_000);
    const plan = planBanAdd(readGameFile(bansPath, BANS_FILENAME) ?? '', classified.target, nowSec);
    if (!plan) {
      // The target can be an IP address, so it is not part of the message.
      throw new PlayerModerationError(409, 'BAN_ALREADY_EXISTS', 'An active ban already exists.');
    }

    const newEntry: BattlEyeBanEntry = {
      ...classified,
      expiresAtSec: input.durationMinutes === 0 ? null : nowSec + input.durationMinutes * 60,
      reason: (input.reason ?? '').trim(),
    };
    this.writeBans(
      server,
      bansPath,
      appendToGameFile(plan.base, formatBanLine(newEntry) + plan.eol),
    );

    const reload = await this.reloadBans(server);
    return { ban: toBanDto(newEntry), reload };
  }

  async removeBan(server: Server, rawTarget: string): Promise<RemoveServerBanResponseDto> {
    const { target } = this.requireBanTarget(rawTarget);
    const battleyeDir = resolveBattlEyeDirectory(server, this.platform);
    const bansPath = battleyeDir && path.join(battleyeDir, BANS_FILENAME);
    const raw = bansPath ? readGameFile(bansPath, BANS_FILENAME) : null;
    const result = raw === null ? null : removeBanLines(raw, target);
    if (!bansPath || !result?.removed) {
      throw new PlayerModerationError(404, 'BAN_NOT_FOUND', 'Ban entry was not found.');
    }
    this.writeBans(server, bansPath, Buffer.from(result.content, 'latin1'));

    const reload = await this.reloadBans(server);
    return { removed: true, target, reload };
  }

  /** Slots are reused, so the command is sent only while the slot still holds that player. */
  private async runOnPlayer(
    server: Server,
    { slot, guid }: SlotPlayer,
    command: string,
  ): Promise<void> {
    const players = parsePlayersResponse(await this.runCommand(server, 'players'));
    if (!players) {
      throw mapUnavailableReason(REASON.BAD_RESPONSE);
    }
    if (players.find(player => player.slot === slot)?.guid?.toLowerCase() !== guid.toLowerCase()) {
      throw new PlayerModerationError(
        409,
        'PLAYER_NOT_IN_SLOT',
        'The player is no longer in that slot. Nothing was sent.',
      );
    }
    await this.runCommand(server, command);
  }

  private async runCommand(server: Server, command: string): Promise<string> {
    const outcome = await this.playerList.executeCommand(server, command);
    if (!outcome.ok) {
      throw mapUnavailableReason(outcome.reason);
    }
    return outcome.response;
  }

  private requireBanTarget(raw: string) {
    const classified = classifyBanTarget(raw);
    if (!classified) {
      throw new PlayerModerationError(
        400,
        'VALIDATION_FAILED',
        'Ban target must be a 32-character BattlEye GUID or valid IPv4 address.',
      );
    }
    return classified;
  }

  private writeBans(server: Server, targetPath: string, content: Buffer): void {
    writeFileAtomically({
      targetPath,
      content,
      serverId: server.id,
      fileName: BANS_FILENAME,
      backupRootDir: this.backupRootDir,
      platform: this.platform,
    });
  }

  private async reloadBans(server: Server): Promise<BanReloadDto> {
    if (server.status === SERVER_STATUS.STOPPED || server.status === SERVER_STATUS.FAILED) {
      return 'not-running';
    }
    if (server.status !== SERVER_STATUS.RUNNING) {
      return 'not-reloaded';
    }
    const outcome = await this.playerList.executeCommand(server, 'loadBans');
    return outcome.ok ? 'reloaded' : 'not-reloaded';
  }
}
