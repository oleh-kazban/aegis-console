import { eq } from 'drizzle-orm';

import {
  LOG_RETENTION_DEFAULTS,
  type LogCleanupSummaryDto,
  logCleanupSummarySchema,
  type LogRetentionPolicyDto,
  type UpdateLogRetentionPolicyDto,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  serverLogRetentionPolicies,
  type ServerLogRetentionPolicyRecord,
} from '@aegis/database';

function parseLastRunSummary(raw: string | null): LogCleanupSummaryDto | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = logCleanupSummarySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function toPolicyDto(row: ServerLogRetentionPolicyRecord): LogRetentionPolicyDto {
  return {
    enabled: row.enabled,
    hotRetentionDays: row.hotRetentionDays,
    archiveEnabled: row.archiveEnabled,
    archiveRetentionDays: row.archiveRetentionDays,
    maxArchiveBytes: row.maxArchiveBytes,
    maxCrashDumps: row.maxCrashDumps,
    runOnStop: row.runOnStop,
    dailySweepEnabled: row.dailySweepEnabled,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    lastRunSummary: parseLastRunSummary(row.lastRunSummaryJson),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function defaultLogRetentionPolicy(): LogRetentionPolicyDto {
  return {
    ...LOG_RETENTION_DEFAULTS,
    lastRunAt: null,
    lastRunSummary: null,
    updatedAt: null,
  };
}

export function getLogRetentionPolicy(
  db: DatabaseInstance['db'],
  serverId: string,
): LogRetentionPolicyDto {
  const row = db
    .select()
    .from(serverLogRetentionPolicies)
    .where(eq(serverLogRetentionPolicies.serverId, serverId))
    .get();
  return row ? toPolicyDto(row) : defaultLogRetentionPolicy();
}

export function upsertLogRetentionPolicy(
  db: DatabaseInstance['db'],
  serverId: string,
  dto: UpdateLogRetentionPolicyDto,
  now = new Date(),
): LogRetentionPolicyDto {
  db.insert(serverLogRetentionPolicies)
    .values({
      serverId,
      enabled: dto.enabled,
      hotRetentionDays: dto.hotRetentionDays,
      archiveEnabled: dto.archiveEnabled,
      archiveRetentionDays: dto.archiveRetentionDays,
      maxArchiveBytes: dto.maxArchiveBytes,
      maxCrashDumps: dto.maxCrashDumps,
      runOnStop: dto.runOnStop,
      dailySweepEnabled: dto.dailySweepEnabled,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: serverLogRetentionPolicies.serverId,
      set: {
        enabled: dto.enabled,
        hotRetentionDays: dto.hotRetentionDays,
        archiveEnabled: dto.archiveEnabled,
        archiveRetentionDays: dto.archiveRetentionDays,
        maxArchiveBytes: dto.maxArchiveBytes,
        maxCrashDumps: dto.maxCrashDumps,
        runOnStop: dto.runOnStop,
        dailySweepEnabled: dto.dailySweepEnabled,
        updatedAt: now,
      },
    })
    .run();

  return getLogRetentionPolicy(db, serverId);
}

export function recordLogCleanupRun(
  db: DatabaseInstance['db'],
  serverId: string,
  summary: LogCleanupSummaryDto,
  now = new Date(),
): void {
  const summaryJson = JSON.stringify(summary);
  db.insert(serverLogRetentionPolicies)
    .values({
      serverId,
      ...LOG_RETENTION_DEFAULTS,
      lastRunAt: now,
      lastRunSummaryJson: summaryJson,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: serverLogRetentionPolicies.serverId,
      set: {
        lastRunAt: now,
        lastRunSummaryJson: summaryJson,
      },
    })
    .run();
}
