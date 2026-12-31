import { and, asc, eq, ne } from 'drizzle-orm';
import crypto from 'node:crypto';
import type { z } from 'zod';

import type {
  createRestartScheduleSchema,
  RestartScheduleDto,
  RestartScheduleListResponseDto,
  UpdateRestartScheduleDto,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  type DsmDatabase,
  type Server,
  type ServerRestartSchedule,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import { ServiceError } from '../service-error';

import { occurrencesAround } from './restart-occurrence';
import type { ServerLifecycleService } from './server-lifecycle.service';

export interface RestartScheduleServiceDeps {
  db: DsmDatabase;
  sqlite: DatabaseInstance['sqlite'];
  lifecycle: Pick<ServerLifecycleService, 'cancelPendingStop'>;
  clock?: () => number;
  resolveTimeZone?: () => string;
}

export function toRestartScheduleDto(row: ServerRestartSchedule): RestartScheduleDto {
  return {
    id: row.id,
    serverId: row.serverId,
    timeOfDay: row.timeOfDay,
    enabled: row.enabled,
    backup: row.backupBefore,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function defaultHostTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function duplicateTimeError(serverName: string, timeOfDay: string): ServiceError {
  const message = `A restart at ${timeOfDay} is already scheduled for "${serverName}".`;
  return new ServiceError(409, 'RESTART_SCHEDULE_TIME_CONFLICT', message, {
    params: { name: serverName, timeOfDay },
    fieldErrors: {
      timeOfDay: {
        code: 'RESTART_SCHEDULE_TIME_CONFLICT',
        message,
        params: { timeOfDay },
      },
    },
  });
}

export class RestartScheduleService {
  private readonly resolveTimeZone: () => string;

  constructor(private readonly deps: RestartScheduleServiceDeps) {
    this.resolveTimeZone = deps.resolveTimeZone ?? defaultHostTimeZone;
  }

  list(server: Server): RestartScheduleListResponseDto {
    const rows = this.deps.db
      .select()
      .from(serverRestartSchedules)
      .where(eq(serverRestartSchedules.serverId, server.id))
      .orderBy(asc(serverRestartSchedules.timeOfDay))
      .all();

    return {
      schedules: rows.map(toRestartScheduleDto),
      hostTimeZone: this.resolveTimeZone(),
      nextRunAt: this.nextRunAt(server, rows),
    };
  }

  private nextRunAt(server: Server, rows: ServerRestartSchedule[]): string | null {
    const now = (this.deps.clock ?? Date.now)();
    const upcoming = rows
      .filter(row => row.enabled)
      .flatMap(row => {
        // A cancelled or skipped run is not next; one with its countdown still pending is.
        const after =
          server.pendingStopScheduleId === row.id ? 0 : (row.lastHandledAt?.getTime() ?? 0);
        const next = occurrencesAround(now, row.timeOfDay).find(at => at > now && at > after);
        return next === undefined ? [] : [next];
      });
    return upcoming.length > 0 ? new Date(Math.min(...upcoming)).toISOString() : null;
  }

  findInServer(serverId: string, scheduleId: string): ServerRestartSchedule | undefined {
    return this.deps.db
      .select()
      .from(serverRestartSchedules)
      .where(
        and(
          eq(serverRestartSchedules.id, scheduleId),
          eq(serverRestartSchedules.serverId, serverId),
        ),
      )
      .get();
  }

  create(
    server: Server,
    data: z.output<typeof createRestartScheduleSchema>,
  ): ServerRestartSchedule {
    const { db, sqlite } = this.deps;
    const id = crypto.randomUUID();
    const now = new Date();

    const insertTx = sqlite.transaction(() => {
      const existing = db
        .select({ id: serverRestartSchedules.id })
        .from(serverRestartSchedules)
        .where(
          and(
            eq(serverRestartSchedules.serverId, server.id),
            eq(serverRestartSchedules.timeOfDay, data.timeOfDay),
          ),
        )
        .get();
      if (existing) {
        return false;
      }

      db.insert(serverRestartSchedules)
        .values({
          id,
          serverId: server.id,
          timeOfDay: data.timeOfDay,
          enabled: data.enabled,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      return true;
    });

    if (!insertTx.immediate()) {
      throw duplicateTimeError(server.name, data.timeOfDay);
    }

    const created = this.findInServer(server.id, id);
    if (!created) {
      throw new ServiceError(500, 'INTERNAL_SERVER_ERROR', 'Created restart schedule not found.');
    }
    return created;
  }

  async update(
    server: Server,
    schedule: ServerRestartSchedule,
    data: UpdateRestartScheduleDto,
  ): Promise<ServerRestartSchedule> {
    const { db, sqlite } = this.deps;
    const nextTime = data.timeOfDay ?? schedule.timeOfDay;
    const nextEnabled = data.enabled ?? schedule.enabled;
    const changed = nextTime !== schedule.timeOfDay || nextEnabled !== schedule.enabled;
    const now = new Date();

    const updateTx = sqlite.transaction(() => {
      if (data.timeOfDay !== undefined && data.timeOfDay !== schedule.timeOfDay) {
        const duplicate = db
          .select({ id: serverRestartSchedules.id })
          .from(serverRestartSchedules)
          .where(
            and(
              eq(serverRestartSchedules.serverId, server.id),
              eq(serverRestartSchedules.timeOfDay, data.timeOfDay),
              ne(serverRestartSchedules.id, schedule.id),
            ),
          )
          .get();
        if (duplicate) {
          return false;
        }
      }

      db.update(serverRestartSchedules)
        .set({
          timeOfDay: nextTime,
          enabled: nextEnabled,
          // Not part of `changed`: it applies to a countdown that is already running.
          backupBefore: data.backup ?? schedule.backupBefore,
          // A changed schedule starts over; an unchanged one keeps its handled or cancelled run.
          ...(changed ? { updatedAt: now, lastHandledAt: null } : {}),
        })
        .where(eq(serverRestartSchedules.id, schedule.id))
        .run();
      return true;
    });

    if (!updateTx.immediate()) {
      throw duplicateTimeError(server.name, nextTime);
    }
    if (changed) {
      await this.cancelCountdownOf(schedule);
    }

    const updated = this.findInServer(server.id, schedule.id);
    if (!updated) {
      throw new ServiceError(404, 'RESTART_SCHEDULE_NOT_FOUND', 'Restart schedule not found.');
    }
    return updated;
  }

  async remove(schedule: ServerRestartSchedule): Promise<void> {
    this.deps.db
      .delete(serverRestartSchedules)
      .where(eq(serverRestartSchedules.id, schedule.id))
      .run();
    await this.cancelCountdownOf(schedule);
  }

  /** Cancels the countdown this schedule started, with the cancel notice; never an operator's. */
  private async cancelCountdownOf(schedule: ServerRestartSchedule): Promise<void> {
    const pending = this.deps.db
      .select({ id: servers.id })
      .from(servers)
      .where(and(eq(servers.id, schedule.serverId), eq(servers.pendingStopScheduleId, schedule.id)))
      .get();
    if (pending) {
      await this.deps.lifecycle.cancelPendingStop(pending.id);
    }
  }
}
