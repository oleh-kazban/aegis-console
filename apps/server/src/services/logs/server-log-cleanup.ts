import { eq } from 'drizzle-orm';
import { access, lstat, mkdir, open, unlink } from 'node:fs/promises';
import path from 'node:path';

import type {
  LogCleanupSummaryDto,
  LogCleanupTrigger,
  RestoreLogArchiveResponseDto,
  UpdateLogRetentionPolicyDto,
} from '@aegis/api-contracts';
import { type DatabaseInstance, type Server, servers } from '@aegis/database';

import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';

import { selectZip32Files, writeDailyZipAtomic } from './server-log-archive-zip';
import { type FolderActivity, logFolderActivity, resolveLogFolders } from './server-log-folders';
import {
  archiveEntryName,
  type DiscoveredLogFile,
  type LogCleanupPlan,
  planLogCleanup,
  resolveServerArchiveDir,
  scanLogFolders,
  scanServerLogArchives,
} from './server-log-inventory';
import { restoreLogArchive, type RestoreLogArchiveOptions } from './server-log-restore';
import { getLogRetentionPolicy, recordLogCleanupRun } from './server-log-retention.repo';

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
  profilesReal: string | null;
  installReal: string | null;
  archiveDir: string;
  summary: LogCleanupSummaryDto;
}

/** Unlinks scanned logs, each inside its own folder; one written since the scan is kept. */
async function removeLogs(
  context: CleanupContext,
  files: readonly DiscoveredLogFile[],
  onError: (file: DiscoveredLogFile, reason: string) => void,
): Promise<DiscoveredLogFile[]> {
  const removed: DiscoveredLogFile[] = [];
  for (const file of files) {
    const rootReal = file.inInstall ? context.installReal : context.profilesReal;
    if (!rootReal) {
      continue;
    }
    try {
      const info = await lstat(file.path);
      if (info.size !== file.size || info.mtime.getTime() !== file.modifiedAt.getTime()) {
        context.summary.skippedActiveFiles += 1;
        continue;
      }
      if (await safeUnlinkContained(file.path, rootReal, context.platform)) {
        removed.push(file);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        onError(file, (err as Error).message);
      }
    }
  }
  return removed;
}

/** One file that cannot be opened must not fail the archive of its whole day. */
async function readableFiles(
  files: readonly DiscoveredLogFile[],
  errors: string[],
): Promise<DiscoveredLogFile[]> {
  const readable: DiscoveredLogFile[] = [];
  for (const file of files) {
    try {
      await (await open(file.path, 'r')).close();
      readable.push(file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        errors.push(`Failed to read '${archiveEntryName(file)}': ${(err as Error).message}`);
      }
    }
  }
  return readable;
}

/** Bundles one day of logs, then unlinks the sources the archive now holds. */
async function archiveDay(
  context: CleanupContext,
  archiveDirReal: string,
  date: string,
  dayFiles: readonly DiscoveredLogFile[],
): Promise<void> {
  const { summary, platform } = context;
  const { files, errors } = selectZip32Files(date, await readableFiles(dayFiles, summary.errors));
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

    const removed = await removeLogs(context, files, (file, reason) =>
      summary.errors.push(`Failed to remove archived log '${archiveEntryName(file)}': ${reason}`),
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
async function pruneLogs(context: CleanupContext, plan: LogCleanupPlan): Promise<void> {
  const { summary } = context;
  const logs = await removeLogs(context, plan.logsToDelete, (file, reason) =>
    summary.errors.push(`Failed to delete log '${archiveEntryName(file)}': ${reason}`),
  );
  const dumps = await removeLogs(context, plan.dumpsToDelete, (dump, reason) =>
    summary.errors.push(`Failed to delete crash dump '${archiveEntryName(dump)}': ${reason}`),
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
  server: Pick<Server, 'id'>;
  profilesDir: string | null;
  installDir?: string | null;
  activity: Readonly<Record<'profiles' | 'install', FolderActivity>>;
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
  const { profilesDir, installDir = null, activity } = options;
  const scanErrors: string[] = [];

  const [logs, existingArchives] = await Promise.all([
    scanLogFolders({ profilesDir, installDir }, platform, message => scanErrors.push(message)),
    scanServerLogArchives(archiveDir, platform),
  ]);

  const plan = planLogCleanup({
    logs,
    archives: existingArchives,
    policy: options.policy,
    activity,
    now,
  });

  const summary = emptySummary(options.trigger, now);
  summary.skippedActiveFiles = plan.preview.skippedActiveFiles;
  summary.errors.push(...scanErrors);

  const context = {
    platform,
    profilesReal: profilesDir ? safeRealpath(profilesDir) : null,
    installReal: installDir ? safeRealpath(installDir) : null,
    archiveDir,
    summary,
  };
  await archiveLogs(context, plan.logsToArchive);
  await pruneLogs(context, plan);

  // Re-scan archives so newly created bundles count toward maxArchiveBytes, then evict.
  const currentArchives = await scanServerLogArchives(archiveDir, platform);
  const archiveDirReal = safeRealpath(archiveDir);
  if (archiveDirReal && currentArchives.length > 0) {
    const archivePlan = planLogCleanup({
      logs: [],
      archives: currentArchives,
      policy: options.policy,
      activity,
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
  private readonly installQueues = new Map<string, Promise<unknown>>();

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

  /**
   * Serialises work on one install folder, which several servers can share. `task` learns whether
   * it had to wait, because the caller's server row is stale by then.
   */
  private queued<T>(installPath: string, task: (waited: boolean) => Promise<T>): Promise<T> {
    const real = safeRealpath(installPath) ?? path.resolve(installPath);
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    const previous = this.installQueues.get(key);
    const result = (previous ?? Promise.resolve()).then(() => task(previous !== undefined));
    const tail: Promise<void> = result
      .then(
        () => undefined,
        () => undefined,
      )
      .then(() => {
        if (this.installQueues.get(key) === tail) {
          this.installQueues.delete(key);
        }
      });
    this.installQueues.set(key, tail);
    return result;
  }

  private readServer(serverId: string): Server | undefined {
    return this.db.select().from(servers).where(eq(servers.id, serverId)).get();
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
    server: Pick<Server, 'id' | 'status' | 'installPath' | 'profilePath' | 'processStartedAt'>,
    trigger: LogCleanupTrigger,
    now?: Date,
  ): Promise<LogCleanupSummaryDto> {
    return this.withLock(server.id, () =>
      this.queued(server.installPath, async waited => {
        const current = waited ? this.readServer(server.id) : server;
        if (!current) {
          return emptySummary(trigger, now ?? new Date());
        }
        const policy = getLogRetentionPolicy(this.db, server.id);
        let summary: LogCleanupSummaryDto;
        try {
          const folders = resolveLogFolders(current);
          summary = await executeLogCleanup({
            server: current,
            profilesDir: folders.profilesDir,
            installDir: folders.installDir,
            activity: logFolderActivity(this.db, current, folders),
            logArchivesRoot: this.logArchivesRoot,
            policy,
            trigger,
            now,
          });
          summary.errors.unshift(...folders.errors);
        } catch (err) {
          this.recordFailure(server.id, trigger, err, now);
          throw err;
        }
        recordLogCleanupRun(this.db, server.id, summary, new Date(summary.completedAt));
        return summary;
      }),
    );
  }

  async restore(
    server: Pick<Server, 'id' | 'installPath' | 'profilePath'>,
    options: Omit<RestoreLogArchiveOptions, 'profilesDir' | 'installDir'>,
  ): Promise<RestoreLogArchiveResponseDto> {
    return this.withLock(server.id, () =>
      this.queued(server.installPath, async waited => {
        const current = waited ? this.readServer(server.id) : server;
        if (!current) {
          return {
            fileName: options.archiveFileName,
            restoredFiles: 0,
            skippedExisting: 0,
            restoredBytes: 0,
            restoredFolders: [],
            errors: ['The server no longer exists.'],
          };
        }
        const { profilesTarget, installDir } = resolveLogFolders(current);
        return restoreLogArchive({ ...options, profilesDir: profilesTarget, installDir });
      }),
    );
  }
}
