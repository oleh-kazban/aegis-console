import { and, desc, eq, gt, lte, ne } from 'drizzle-orm';

import type { SessionDto } from '@aegis/api-contracts';
import { type DsmDatabase, type Session, sessions } from '@aegis/database';

import { parseUserAgent } from '../../utils/user-agent';
import type { SseHub } from '../realtime/sse-hub';

const TOUCH_INTERVAL_MS = 60_000;

/** The session when it exists and has not expired. Never writes. */
export function findLiveSession(
  db: DsmDatabase,
  sid: string,
  now: Date = new Date(),
): Session | undefined {
  const session = db.select().from(sessions).where(eq(sessions.id, sid)).get();
  return session && session.expiresAt.getTime() > now.getTime() ? session : undefined;
}

/** Deletes every session that expired at or before `now`. Returns how many rows went. */
export function deleteExpiredSessions(db: DsmDatabase, now: Date): number {
  return db.delete(sessions).where(lte(sessions.expiresAt, now)).run().changes;
}

/** Records activity, at most once a minute (SQLite WAL write contention guard, ARCH-04). */
export function touchSession(db: DsmDatabase, session: Session, now: Date): void {
  if (now.getTime() - session.lastActiveAt.getTime() > TOUCH_INTERVAL_MS) {
    db.update(sessions).set({ lastActiveAt: now }).where(eq(sessions.id, session.id)).run();
  }
}

/**
 * Deletes one session, or every session of a user except `exceptSid`, then ends their event
 * streams. Rows go first so a stream cannot outlive its session. Returns the deleted ids.
 */
export function revokeSessions(
  { db, hub }: { db: DsmDatabase; hub: Pick<SseHub, 'closeSession'> },
  target: { sid: string } | { userId: string; exceptSid?: string },
): string[] {
  let where;
  if ('sid' in target) {
    where = eq(sessions.id, target.sid);
  } else if (target.exceptSid === undefined) {
    where = eq(sessions.userId, target.userId);
  } else {
    where = and(eq(sessions.userId, target.userId), ne(sessions.id, target.exceptSid));
  }
  const ids = db.delete(sessions).where(where).returning({ id: sessions.id }).all();
  return ids.map(({ id }) => {
    hub.closeSession(id);
    return id;
  });
}

/** Unexpired sessions of a user, most recently active first. */
export function listSessions(db: DsmDatabase, userId: string, currentSid?: string): SessionDto[] {
  return (
    db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.lastActiveAt))
      .all()
      // Field by field: refresh token identifiers must not leave the server.
      .map(s => ({
        id: s.id,
        userAgent: s.userAgent ?? null,
        ipAddress: s.ipAddress ?? null,
        deviceSummary: parseUserAgent(s.userAgent),
        lastActiveAt: s.lastActiveAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        isCurrent: Boolean(currentSid && s.id === currentSid),
      }))
  );
}

/** Ends a session only when it belongs to the user; false when it does not. */
export function revokeOwnedSession(
  { db, hub }: { db: DsmDatabase; hub: Pick<SseHub, 'closeSession'> },
  userId: string,
  sid: string,
): boolean {
  const owned = db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sid), eq(sessions.userId, userId)))
    .get();
  if (!owned) return false;
  revokeSessions({ db, hub }, { sid });
  return true;
}
