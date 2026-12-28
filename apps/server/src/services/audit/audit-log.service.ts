import type Database from 'better-sqlite3';
import { and, count, desc, eq, gt, lt, ne, type SQL, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';

import {
  AUDIT_PAGE_SIZE,
  type AuditAction,
  type AuditActorType,
  type AuditDetailsDto,
  auditDetailsSchema,
  type AuditEntryDto,
  type AuditFiltersResponseDto,
  type AuditListResponseDto,
  type AuditQueryDto,
} from '@aegis/api-contracts';
import { auditLog, type AuditLogRecord, type DsmDatabase } from '@aegis/database';

export const AUDIT_RETENTION_DAYS = 180;
export const FAILED_SIGN_IN_CAP = 1000;
export const FAILED_SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT_LENGTH = 500;

export interface AuditRecord {
  action: AuditAction;
  actorType: AuditActorType;
  actor?: string | null;
  serverId?: string | null;
  serverName?: string | null;
  target?: string | null;
  clientAddress?: string | null;
  details?: AuditDetailsDto;
}

export interface FailedSignIn {
  /** The stored username of the matched account; never the typed value. */
  username: string | null;
  clientAddress: string;
  reason: 'wrong_password' | 'unknown_user' | 'disabled' | 'too_many_attempts';
}

interface AuditLogDeps {
  db: DsmDatabase;
  sqlite: Database.Database;
  logger: Pick<FastifyBaseLogger, 'error'>;
  now?: () => number;
}

function capped(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH - 1)}…` : value;
}

function serializeDetails(details: AuditDetailsDto | undefined): string | null {
  if (!details) return null;
  const { reason, ...rest } = details;
  const json = JSON.stringify({ ...rest, ...(reason ? { reason: capped(reason) } : {}) });
  return json === '{}' ? null : json;
}

function parseDetails(json: string | null): AuditDetailsDto | null {
  if (!json) return null;
  try {
    return auditDetailsSchema.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    return null;
  }
}

function toEntry(row: AuditLogRecord): AuditEntryDto {
  return {
    ...row,
    at: new Date(row.at).toISOString(),
    firstAt: new Date(row.firstAt).toISOString(),
    details: parseDetails(row.details),
  };
}

/** The only code that reads or writes `audit_log`. Writing never throws: the action has happened. */
export class AuditLog {
  private readonly now: () => number;

  constructor(private readonly deps: AuditLogDeps) {
    this.now = deps.now ?? Date.now;
  }

  record(entry: AuditRecord): void {
    try {
      const at = this.now();
      this.deps.db
        .insert(auditLog)
        .values({
          at,
          firstAt: at,
          action: entry.action,
          actorType: entry.actorType,
          actor: capped(entry.actor),
          serverId: entry.serverId ?? null,
          serverName: capped(entry.serverName),
          target: capped(entry.target),
          clientAddress: capped(entry.clientAddress),
          details: serializeDetails(entry.details),
        })
        .run();
    } catch (err) {
      this.deps.logger.error({ err, action: entry.action }, 'Audit record not written');
    }
  }

  /** Repeats within the window collapse into one record; the newest `FAILED_SIGN_IN_CAP` are kept. */
  recordFailedSignIn({ username, clientAddress, reason }: FailedSignIn): void {
    const action: AuditAction = 'signInFailed';
    try {
      const { db, sqlite } = this.deps;
      const now = this.now();
      const target = capped(username);
      const address = capped(clientAddress);
      const details = serializeDetails({ reason });
      sqlite
        .transaction(() => {
          const open = db
            .select({ id: auditLog.id })
            .from(auditLog)
            .where(
              and(
                eq(auditLog.action, action),
                sql`${auditLog.target} IS ${target}`,
                sql`${auditLog.clientAddress} IS ${address}`,
                gt(auditLog.firstAt, now - FAILED_SIGN_IN_WINDOW_MS),
              ),
            )
            .get();
          if (open) {
            db.update(auditLog)
              .set({ attempts: sql`${auditLog.attempts} + 1`, at: now, details })
              .where(eq(auditLog.id, open.id))
              .run();
            return;
          }
          db.insert(auditLog)
            .values({
              at: now,
              firstAt: now,
              action,
              actorType: 'none',
              target,
              clientAddress: address,
              details,
            })
            .run();
          sqlite
            .prepare(
              `DELETE FROM audit_log WHERE id IN (
                 SELECT id FROM audit_log WHERE action = ? ORDER BY at DESC, id DESC LIMIT -1 OFFSET ?
               )`,
            )
            .run(action, FAILED_SIGN_IN_CAP);
        })
        .immediate();
    } catch (err) {
      this.deps.logger.error({ err, action }, 'Audit record not written');
    }
  }

  list({ page = 1, actor, serverId, failedSignIns = 'true' }: AuditQueryDto): AuditListResponseDto {
    const filters: SQL[] = [];
    const pageNumber = Number(page);
    if (actor === 'system') filters.push(eq(auditLog.actorType, 'system'));
    else if (actor !== undefined) {
      filters.push(eq(auditLog.actorType, 'user'), eq(auditLog.actor, actor.slice('user:'.length)));
    }
    if (serverId !== undefined) filters.push(eq(auditLog.serverId, serverId));
    if (failedSignIns === 'false') filters.push(ne(auditLog.action, 'signInFailed'));
    const where = and(...filters);

    const total =
      this.deps.db.select({ value: count() }).from(auditLog).where(where).get()?.value ?? 0;
    const rows = this.deps.db
      .select()
      .from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(AUDIT_PAGE_SIZE)
      .offset((pageNumber - 1) * AUDIT_PAGE_SIZE)
      .all();
    return { entries: rows.map(toEntry), total, page: pageNumber, pageSize: AUDIT_PAGE_SIZE };
  }

  /** Everyone and every server the log names, deleted ones included. */
  filters(): AuditFiltersResponseDto {
    const operators = this.deps.sqlite
      .prepare(
        `SELECT DISTINCT actor FROM audit_log
         WHERE actor_type = 'user' AND actor IS NOT NULL ORDER BY actor COLLATE NOCASE`,
      )
      .all() as { actor: string }[];
    // A server that still exists goes by its current name. For a deleted one, SQLite takes
    // `server_name` from the row that holds MAX(at).
    const servers = this.deps.sqlite
      .prepare(
        `SELECT a.server_id AS id, COALESCE(s.name, a.server_name) AS label, MAX(a.at)
         FROM audit_log a LEFT JOIN servers s ON s.id = a.server_id
         WHERE a.server_id IS NOT NULL AND a.server_name IS NOT NULL
         GROUP BY a.server_id ORDER BY label COLLATE NOCASE`,
      )
      .all() as { id: string; label: string }[];
    return {
      operators: operators.map(row => row.actor),
      servers: servers.map(({ id, label }) => ({ id, name: label })),
    };
  }

  purge(): void {
    this.deps.db
      .delete(auditLog)
      .where(lt(auditLog.at, this.now() - AUDIT_RETENTION_DAYS * DAY_MS))
      .run();
  }
}
