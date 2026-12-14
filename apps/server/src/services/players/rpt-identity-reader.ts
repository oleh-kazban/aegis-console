import { and, eq, notInArray } from 'drizzle-orm';
import { lstat, open, readdir } from 'node:fs/promises';
import path from 'node:path';

import { type DsmDatabase, type Server, serverRptCursors } from '@aegis/database';

import { resolveProfileDirectory } from '../server/battleye-config.service';

import { guidFromSteam64 } from './player-identity';
import {
  PLAYER_RETENTION_MS,
  type PlayerRosterService,
  type PlayerSighting,
} from './player-roster.service';

const DEFAULT_CHUNK_BYTES = 1024 * 1024;
const MAX_LINE_LENGTH = 512;
const HALF_DAY_MS = 12 * 60 * 60 * 1000;
const NEWLINE = 0x0a;

const RPT_NAME = /_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.RPT$/i;
const LINE_TIME = /^ ?(\d{1,2}):(\d{2}):(\d{2})/;
// Player names are chosen by the player: the whole line must match, from its timestamp to its
// fixed end, so that a name holding a fake suffix cannot replace the real ID.
const CONNECT_LINE =
  /^ ?\d{1,2}:\d{2}:\d{2}(?:\.\d{1,3})? Player "(.+)" \(steamID=(\d{17}) pos=[^()"]*\) is connected$/;

/** The name and Steam64 of a connect line, or `null` for any other line. */
export function parseConnectLine(line: string): { name: string; steam64: string } | null {
  const text = line.endsWith('\r') ? line.slice(0, -1) : line;
  if (text.length > MAX_LINE_LENGTH || !text.includes('steamID=')) {
    return null;
  }
  const match = CONNECT_LINE.exec(text);
  return match ? { name: match[1], steam64: match[2] } : null;
}

/** The local start time in an RPT file name, or `null` when the name is not an RPT log. */
export function rptStartTime(fileName: string): Date | null {
  const match = RPT_NAME.exec(fileName);
  if (!match) {
    return null;
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  return new Date(year, month - 1, day, hour, minute, second);
}

/** RPT lines carry a time of day only: it is on the previous line's date, or on the next one. */
function lineTime(line: string, previous: number): number {
  const match = LINE_TIME.exec(line);
  if (!match) {
    return previous;
  }
  const time = new Date(previous);
  time.setHours(Number(match[1]), Number(match[2]), Number(match[3]), 0);
  if (previous - time.getTime() > HALF_DAY_MS) {
    time.setDate(time.getDate() + 1);
  }
  return time.getTime();
}

export interface RptIdentityReaderOptions {
  db: DsmDatabase;
  roster: PlayerRosterService;
  logger: { warn: (details: object, message: string) => void };
  now?: () => number;
  chunkBytes?: number;
}

interface Cursor {
  offset: number;
  lastLineAt: number;
}

/**
 * Records the Steam64 of every player in the server's RPT logs (DSM-00201). A per-file cursor
 * in SQLite makes each line be read once, across restarts and log rotation.
 */
export class RptIdentityReader {
  private readonly db: DsmDatabase;
  private readonly roster: PlayerRosterService;
  private readonly logger: RptIdentityReaderOptions['logger'];
  private readonly now: () => number;
  private readonly chunkBytes: number;
  private readonly warned = new Map<string, string>();
  private stopped = false;

  constructor(options: RptIdentityReaderOptions) {
    this.db = options.db;
    this.roster = options.roster;
    this.logger = options.logger;
    this.now = options.now ?? Date.now;
    this.chunkBytes = options.chunkBytes ?? DEFAULT_CHUNK_BYTES;
  }

  stop(): void {
    this.stopped = true;
  }

  /** Reads what was appended to the server's recent RPT files. Never throws. */
  async scan(server: Server): Promise<void> {
    try {
      const dir = resolveProfileDirectory(server);
      if (!dir) {
        return;
      }
      const names = await readdir(dir);
      this.db
        .delete(serverRptCursors)
        .where(
          and(
            eq(serverRptCursors.serverId, server.id),
            notInArray(serverRptCursors.fileName, names),
          ),
        )
        .run();

      const files = names
        .flatMap(name => {
          const startedAt = rptStartTime(name);
          return startedAt ? [{ name, startedAt: startedAt.getTime() }] : [];
        })
        .sort((a, b) => a.startedAt - b.startedAt);
      let failed = false;
      for (const file of files) {
        if (this.stopped) {
          return;
        }
        try {
          await this.readFile(server.id, path.join(dir, file.name), file);
        } catch (err) {
          failed = true;
          this.warn(server.id, err);
        }
      }
      if (!failed) {
        this.warned.delete(server.id);
      }
    } catch (err) {
      this.warn(server.id, err);
    }
  }

  private async readFile(
    serverId: string,
    filePath: string,
    { name, startedAt }: { name: string; startedAt: number },
  ): Promise<void> {
    const info = await lstat(filePath);
    // `lstat`, so a symlink is not a file here and is never followed.
    if (!info.isFile() || info.mtimeMs < this.now() - PLAYER_RETENTION_MS) {
      return;
    }
    const saved = this.db
      .select()
      .from(serverRptCursors)
      .where(and(eq(serverRptCursors.serverId, serverId), eq(serverRptCursors.fileName, name)))
      .get();
    let cursor: Cursor =
      saved && saved.offset <= info.size
        ? { offset: saved.offset, lastLineAt: saved.lastLineAt.getTime() }
        : { offset: 0, lastLineAt: startedAt };
    if (cursor.offset >= info.size) {
      return;
    }

    const handle = await open(filePath, 'r');
    try {
      while (cursor.offset < info.size && !this.stopped) {
        const buffer = Buffer.alloc(Math.min(this.chunkBytes, info.size - cursor.offset));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, cursor.offset);
        const end = buffer.subarray(0, bytesRead).lastIndexOf(NEWLINE) + 1;
        if (end === 0 && bytesRead < this.chunkBytes) {
          return; // A partial last line: wait for its newline.
        }
        cursor = this.store(serverId, name, buffer.subarray(0, end || bytesRead), cursor);
      }
    } finally {
      await handle.close();
    }
  }

  /** Records one chunk's sightings and moves the cursor, in one transaction. */
  private store(serverId: string, fileName: string, chunk: Buffer, from: Cursor): Cursor {
    const oldest = this.now() - PLAYER_RETENTION_MS;
    const sightings: PlayerSighting[] = [];
    let lastLineAt = from.lastLineAt;
    for (const line of chunk.toString('utf8').split('\n')) {
      lastLineAt = lineTime(line, lastLineAt);
      const found = parseConnectLine(line);
      if (found && lastLineAt >= oldest) {
        sightings.push({
          ...found,
          guid: guidFromSteam64(found.steam64),
          ip: null,
          seenAt: new Date(lastLineAt),
        });
      }
    }

    const offset = from.offset + chunk.length;
    const values = { offset, lastLineAt: new Date(lastLineAt) };
    this.db.transaction(() => {
      this.roster.record(serverId, sightings);
      this.db
        .insert(serverRptCursors)
        .values({ serverId, fileName, ...values })
        .onConflictDoUpdate({
          target: [serverRptCursors.serverId, serverRptCursors.fileName],
          set: values,
        })
        .run();
    });
    return { offset, lastLineAt };
  }

  /** Once per server and reason, and the error code only: paths, lines and names stay out. */
  private warn(serverId: string, err: unknown): void {
    const { code, errorCode } = err as { code?: string; errorCode?: string };
    const reason = code ?? errorCode ?? 'UNKNOWN';
    if (this.warned.get(serverId) !== reason) {
      this.warned.set(serverId, reason);
      this.logger.warn({ serverId, reason }, 'Player identities could not be read from the logs');
    }
  }
}
