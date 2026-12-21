import { access, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';

import type {
  LogCleanupSummaryDto,
  LogCleanupTrigger,
  RestoreLogArchiveResponseDto,
  UpdateLogRetentionPolicyDto,
} from '@aegis/api-contracts';
import type { DatabaseInstance, Server } from '@aegis/database';

import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';

import { selectZip32Files, writeDailyZipAtomic } from './server-log-archive-zip';
import {
  type DiscoveredLogFile,
  type LogCleanupPlan,
  planLogCleanup,
  resolveServerArchiveDir,
  scanServerLogArchives,
  scanServerLogFiles,
} from './server-log-inventory';
import { restoreLogArchive, type RestoreLogArchiveOptions } from './server-log-restore';
import { getLogRetentionPolicy, recordLogCleanupRun } from './server-log-retention.repo';
import { isProfilesDirIdle } from './server-log-shared-profiles';

export { restoreLogArchive };

export class LogCleanupInProgressError extends Error {
  constructor(serverId: string) {
    super(`Log cleanup is already running for server '${serverId}'.`);
    this.name = 'LogCleanupInProgressError';
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function pickArchiveFileName(archiveDirReal: string, date: string): Promise<string> {
  const base = `logs-${date}.zip`;
  if (!(await fileExists(path.join(archiveDirReal, base)))) {
    return base;
  }
  for (let suffix = 1; suffix < 10_000; suffix += 1) {
    const candidate = `logs-${date}-${suffix}.zip`;
    if (!(await fileExists(path.join(archiveDirReal, candidate)))) {
      return candidate;
    }
  }
  throw new Error(`Unable to allocate archive filename for ${date}.`);
}

async function safeUnlinkContained(
  filePath: string,
  rootReal: string,
  platform: NodeJS.Platform,
): Promise<boolean> {
  if (!isPathContainedWithin(filePath, rootReal, platform)) {
    throw new Error(`Refused to unlink path outside root: ${path.basename(filePath)}`);
  }
  try {
    await unlink(filePath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

/** Unlinks each item inside `rootReal`, collecting failures instead of stopping at one. */
async function removeContained<T extends { path: string }>(
  items: readonly T[],
  rootReal: string,
  platform: NodeJS.Platform,
  onError: (item: T, reason: string) => void,
): Promise<T[]> {
  const removed: T[] = [];
  for (const item of items) {
    try {
      if (await safeUnlinkContained(item.path, rootReal, platform)) {
        removed.push(item);
      }
    } catch (err) {
      onError(item, (err as Error).message);
    }
  }
  return removed;
}

function sumSizes(files: readonly DiscoveredLogFile[]): number {
  return files.reduce((sum, file) => sum + file.size, 0);
}

function groupFilesByUtcDate(
  files: readonly DiscoveredLogFile[],
): Map<string, DiscoveredLogFile[]> {
  const groups = new Map<string, DiscoveredLogFile[]>();
  for (const file of files) {
    const date = file.modifiedAt.toISOString().slice(0, 10);
    const bucket = groups.get(date);
    if (bucket) {
      bucket.push(file);
    } else {
      groups.set(date, [file]);
    }
  }
  return groups;
}

interface CleanupContext {
  platform: NodeJS.Platform;
  profilesReal: string;
  archiveDir: string;
  summary: LogCleanupSummaryDto;
}

/** Bundles one day of logs, then unlinks the sources the archive now holds. */
async function archiveDay(
  context: CleanupContext,
  archiveDirReal: string,
  date: string,
  dayFiles: readonly DiscoveredLogFile[],
): Promise<void> {
  const { summary, platform, profilesReal } = context;
  const { files, errors } = selectZip32Files(date, dayFiles);
  summary.errors.push(...errors);
  if (files.length === 0) {
    return;
  }
  try {
    const finalFileName = await pickArchiveFileName(archiveDirReal, date);
    const { archiveBytes } = await writeDailyZipAtomic(
      archiveDirReal,
      finalFileName,
      files,
      platform,
    );
    summary.archivesCreated += 1;

    const removed = await removeContained(files, profilesReal, platform, (file, reason) =>
      summary.errors.push(`Failed to remove archived log '${file.name}': ${reason}`),
    );
    summary.archivedFiles += removed.length;
    summary.deletedLogs += removed.length;
    summary.reclaimedBytes += Math.max(0, sumSizes(removed) - archiveBytes);
  } catch (err) {
    summary.errors.push(`Failed to create archive for ${date}: ${(err as Error).message}`);
  }
}

async function archiveLogs(
  context: CleanupContext,
  files: readonly DiscoveredLogFile[],
): Promise<void> {
  if (files.length === 0) {
    return;
  }
  await mkdir(context.archiveDir, { recursive: true });
  const archiveDirReal = safeRealpath(context.archiveDir);
  if (!archiveDirReal) {
    context.summary.errors.push('Failed to resolve archive directory after creation.');
    return;
  }
  for (const [date, dayFiles] of groupFilesByUtcDate(files)) {
    await archiveDay(context, archiveDirReal, date, dayFiles);
  }
}

/** Direct deletion of expired logs and count-based crash dump (.mdmp) pruning. */
async function pruneProfiles(context: CleanupContext, plan: LogCleanupPlan): Promise<void> {
  const { summary, platform, profilesReal } = context;
  const logs = await removeContained(plan.logsToDelete, profilesReal, platform, (file, reason) =>
    summary.errors.push(`Failed to delete log '${file.name}': ${reason}`),
  );
  const dumps = await removeContained(plan.dumpsToDelete, profilesReal, platform, (dump, reason) =>
    summary.errors.push(`Failed to delete crash dump '${dump.name}': ${reason}`),
  );
  summary.deletedLogs += logs.length;
  summary.deletedDumps += dumps.length;
  summary.reclaimedBytes += sumSizes(logs) + sumSizes(dumps);
}

function emptySummary(trigger: LogCleanupTrigger, now: Date): LogCleanupSummaryDto {
  return {
    trigger,
    completedAt: now.toISOString(),
    archivedFiles: 0,
    archivesCreated: 0,
    deletedLogs: 0,
    deletedDumps: 0,
    deletedArchives: 0,
    reclaimedBytes: 0,
    skippedActiveFiles: 0,
    errors: [],
  };
}

export interface RunLogCleanupOptions {
  server: Pick<Server, 'id' | 'status'>;
  profilesDir: string | null;
  logArchivesRoot: string;
  policy: UpdateLogRetentionPolicyDto;
  trigger: LogCleanupTrigger;
  now?: Date;
  platform?: NodeJS.Platform;
}

/**
 * Executes the two-tier DayZ log cleanup (daily `.zip` archiving, direct log deletion, `.mdmp`
 * count pruning, and archive age/size eviction). Source files are never unlinked until their
 * daily `.zip` archive is atomically committed to disk.
 */
export async function executeLogCleanup(
  options: RunLogCleanupOptions,
): Promise<LogCleanupSummaryDto> {
  const now = options.now ?? new Date();
  const platform = options.platform ?? process.platform;
  const archiveDir = resolveServerArchiveDir(options.logArchivesRoot, options.server.id);
  const serverStopped = options.server.status === 'stopped';

  const [logs, existingArchives] = await Promise.all([
    scanServerLogFiles(options.profilesDir, platform),
    scanServerLogArchives(archiveDir, platform),
  ]);

  const plan = planLogCleanup({
    logs,
    archives: existingArchives,
    policy: options.policy,
    serverStopped,
    now,
  });

  const summary = emptySummary(options.trigger, now);
  summary.skippedActiveFiles = plan.preview.skippedActiveFiles;

  const profilesReal = options.profilesDir ? safeRealpath(options.profilesDir) : null;
  if (profilesReal) {
    const context = { platform, profilesReal, archiveDir, summary };
    await archiveLogs(context, plan.logsToArchive);
    await pruneProfiles(context, plan);
  }

  // Re-scan archives so newly created bundles count toward maxArchiveBytes, then evict.
  const currentArchives = await scanServerLogArchives(archiveDir, platform);
  const archiveDirReal = safeRealpath(archiveDir);
  if (archiveDirReal && currentArchives.length > 0) {
    const archivePlan = planLogCleanup({
      logs: [],
      archives: currentArchives,
      policy: options.policy,
      serverStopped,
      now,
    });
    const removed = await removeContained(
      archivePlan.archivesToDelete,
      archiveDirReal,
      platform,
      (archive, reason) =>
        summary.errors.push(`Failed to delete archive '${archive.fileName}': ${reason}`),
    );
    summary.deletedArchives += removed.length;
    summary.reclaimedBytes += removed.reduce((sum, archive) => sum + archive.sizeBytes, 0);
  }

  return summary;
}

/** Coordinates per-server cleanup and restore with an in-memory mutex and DB run recording. */
export class ServerLogCleanupService {
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly db: DatabaseInstance['db'],
    private readonly logArchivesRoot: string,
  ) {}

  isRunning(serverId: string): boolean {
    return this.inFlight.has(serverId);
  }

  private async withLock<T>(serverId: string, task: () => Promise<T>): Promise<T> {
    if (this.inFlight.has(serverId)) {
      throw new LogCleanupInProgressError(serverId);
    }
    this.inFlight.add(serverId);
    try {
      return await task();
    } finally {
      this.inFlight.delete(serverId);
    }
  }

  /** Persists a run that failed as a whole, so the card can show why. */
  recordFailure(
    serverId: string,
    trigger: LogCleanupTrigger,
    error: unknown,
    now = new Date(),
  ): void {
    const message = error instanceof Error ? error.message : String(error);
    try {
      recordLogCleanupRun(
        this.db,
        serverId,
        { ...emptySummary(trigger, now), errors: [message] },
        now,
      );
    } catch {
      // The server can be deleted mid-run; the caller still reports the original error.
    }
  }

  async run(
    server: Pick<Server, 'id' | 'status'>,
    profilesDir: string | null,
    trigger: LogCleanupTrigger,
    now?: Date,
  ): Promise<LogCleanupSummaryDto> {
    return this.withLock(server.id, async () => {
      const policy = getLogRetentionPolicy(this.db, server.id);
      let summary: LogCleanupSummaryDto;
      try {
        summary = await executeLogCleanup({
          server: {
            id: server.id,
            status: isProfilesDirIdle(this.db, server, profilesDir) ? 'stopped' : 'running',
          },
          profilesDir,
          logArchivesRoot: this.logArchivesRoot,
          policy,
          trigger,
          now,
        });
      } catch (err) {
        this.recordFailure(server.id, trigger, err, now);
        throw err;
      }
      recordLogCleanupRun(this.db, server.id, summary, new Date(summary.completedAt));
      return summary;
    });
  }

  async restore(
    serverId: string,
    options: RestoreLogArchiveOptions,
  ): Promise<RestoreLogArchiveResponseDto> {
    return this.withLock(serverId, () => restoreLogArchive(options));
  }
}
