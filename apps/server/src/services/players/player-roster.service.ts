import { desc, eq, lt, sql } from 'drizzle-orm';
import crypto from 'node:crypto';

import { type DsmDatabase, serverPlayers } from '@aegis/database';

/** How long a player who is not seen again is kept. */
export const PLAYER_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/** A player seen in the RCON list (`ip`) or in an RPT log (`steam64`). */
export interface PlayerSighting {
  guid: string;
  name: string;
  ip: string | null;
  steam64: string | null;
  seenAt: Date;
}

export interface StoredPlayer {
  guid: string;
  name: string;
  ip: string | null;
  steam64: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

export interface PlayerRosterServiceOptions {
  db: DsmDatabase;
}

/**
 * Persists seen players in SQLite (`server_players`) per server so operators can still look up
 * and ban players after they disconnect or the server stops.
 */
export class PlayerRosterService {
  private readonly db: DsmDatabase;

  constructor(options: PlayerRosterServiceOptions) {
    this.db = options.db;
  }

  /**
   * Stores sightings in one transaction. Log sightings can be older than what is stored: the
   * name, IP and last-seen time only ever move forward.
   */
  record(serverId: string, sightings: readonly PlayerSighting[]): void {
    const newer = sql`excluded.last_seen_at >= ${serverPlayers.lastSeenAt}`;
    this.db.transaction(() => {
      for (const sighting of sightings) {
        this.db
          .insert(serverPlayers)
          .values({
            id: crypto.randomUUID(),
            serverId,
            guid: sighting.guid.toLowerCase(),
            lastName: sighting.name,
            // `''` means no IP: the column is NOT NULL and a table rebuild is not worth it.
            lastIp: sighting.ip ?? '',
            steam64: sighting.steam64,
            firstSeenAt: sighting.seenAt,
            lastSeenAt: sighting.seenAt,
          })
          .onConflictDoUpdate({
            target: [serverPlayers.serverId, serverPlayers.guid],
            set: {
              lastName: sql`case when ${newer} then excluded.last_name else ${serverPlayers.lastName} end`,
              lastIp: sql`case when ${newer} and excluded.last_ip <> '' then excluded.last_ip else ${serverPlayers.lastIp} end`,
              steam64: sql`coalesce(excluded.steam64, ${serverPlayers.steam64})`,
              firstSeenAt: sql`min(${serverPlayers.firstSeenAt}, excluded.first_seen_at)`,
              lastSeenAt: sql`max(${serverPlayers.lastSeenAt}, excluded.last_seen_at)`,
            },
          })
          .run();
      }
    });
  }

  /** Every stored player of a server, newest first. */
  list(serverId: string): StoredPlayer[] {
    return this.db
      .select()
      .from(serverPlayers)
      .where(eq(serverPlayers.serverId, serverId))
      .orderBy(desc(serverPlayers.lastSeenAt))
      .all()
      .map(row => ({
        guid: row.guid,
        name: row.lastName,
        ip: row.lastIp || null,
        steam64: row.steam64,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
      }));
  }

  /** Deletes players of every server that were last seen before `before`. */
  prune(before: Date): void {
    this.db.delete(serverPlayers).where(lt(serverPlayers.lastSeenAt, before)).run();
  }
}
