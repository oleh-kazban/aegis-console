import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import {
  LOG_ARCHIVE_FILE_PATTERN,
  type LogArchiveItemDto,
  type LogCleanupPreviewDto,
  type LogStorageBucketDto,
  type LogStorageCategory,
  type ServerLogKind,
  type ServerLogStorageDto,
  type UpdateLogRetentionPolicyDto,
} from '@aegis/api-contracts';

import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';

import { isPlainLogFileName, LOG_KIND_CONFIG } from './server-log';

export const CRASH_DUMP_PATTERN = /\.mdmp$/i;
export const ACTIVE_LOG_SAFETY_WINDOW_MS = 10 * 60 * 1000;
export const ESTIMATED_ZIP_SAVINGS_RATIO = 0.9;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ARCHIVE_DATE_PATTERN = /^logs-(\d{4}-\d{2}-\d{2})(?:-\d+)?\.zip$/;
const TEXT_LOG_KINDS: readonly ServerLogKind[] = ['rpt', 'adm', 'script', 'crash'];

export interface DiscoveredLogFile {
  category: LogStorageCategory;
  name: string;
  path: string;
  size: number;
  modifiedAt: Date;
}

export interface DiscoveredArchiveFile extends Omit<LogArchiveItemDto, 'fileCount'> {
  path: string;
  createdAtDate: Date;
}

export interface LogCleanupPlan {
  logsToArchive: DiscoveredLogFile[];
  logsToDelete: DiscoveredLogFile[];
  dumpsToDelete: DiscoveredLogFile[];
  archivesToDelete: DiscoveredArchiveFile[];
  preview: LogCleanupPreviewDto;
}

/** Classifies a flat filename inside `profiles/` into a DayZ log category, or `null` if unrelated. */
export function classifyProfileLogFile(name: string): LogStorageCategory | null {
  for (const kind of TEXT_LOG_KINDS) {
    if (isPlainLogFileName(name, LOG_KIND_CONFIG[kind].pattern)) {
      return kind;
    }
  }
  if (isPlainLogFileName(name, CRASH_DUMP_PATTERN)) {
    return 'dump';
  }
  return null;
}

/** Resolves `<logArchivesRoot>/<serverId>` after validating `serverId` is a plain single segment. */
export function resolveServerArchiveDir(logArchivesRoot: string, serverId: string): string {
  if (
    !serverId ||
    serverId === '.' ||
    serverId === '..' ||
    /[\\/\0:]/.test(serverId) ||
    path.basename(serverId) !== serverId
  ) {
    throw new Error(`Invalid server archive directory segment: '${serverId}'.`);
  }
  return path.join(logArchivesRoot, serverId);
}

/**
 * Scans the flat `<server.profilesPath>` root for DayZ logs and crash dumps, newest first.
 * Rejects symlinks/junctions and enforces resolved-path containment inside `profilesDir`.
 */
export async function scanServerLogFiles(
  profilesDir: string | null,
  platform: NodeJS.Platform = process.platform,
): Promise<DiscoveredLogFile[]> {
  if (!profilesDir) {
    return [];
  }
  const profilesReal = safeRealpath(profilesDir);
  if (!profilesReal) {
    return [];
  }

  let entries;
  try {
    entries = await readdir(profilesReal, { withFileTypes: true });
  } catch {
    return [];
  }

  const files: DiscoveredLogFile[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const category = classifyProfileLogFile(entry.name);
    if (!category) {
      continue;
    }
    const candidatePath = path.join(profilesReal, entry.name);
    if (!isPathContainedWithin(candidatePath, profilesReal, platform)) {
      continue;
    }
    try {
      const info = await lstat(candidatePath);
      if (info.isSymbolicLink() || !info.isFile()) {
        continue;
      }
      files.push({
        category,
        name: entry.name,
        path: candidatePath,
        size: info.size,
        modifiedAt: info.mtime,
      });
    } catch {
      // File disappeared or became unreadable between readdir and lstat.
    }
  }

  files.sort(
    (a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime() || (b.name > a.name ? 1 : -1),
  );
  return files;
}

/**
 * Scans `<logArchivesRoot>/<serverId>` for daily `.zip` archives, newest first.
 * Rejects symlinks/junctions and any non-matching filename.
 */
export async function scanServerLogArchives(
  archiveDir: string,
  platform: NodeJS.Platform = process.platform,
): Promise<DiscoveredArchiveFile[]> {
  const archiveReal = safeRealpath(archiveDir);
  if (!archiveReal) {
    return [];
  }

  let entries;
  try {
    entries = await readdir(archiveReal, { withFileTypes: true });
  } catch {
    return [];
  }

  const archives: DiscoveredArchiveFile[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink() || !LOG_ARCHIVE_FILE_PATTERN.test(entry.name)) {
      continue;
    }
    const dateMatch = ARCHIVE_DATE_PATTERN.exec(entry.name);
    if (!dateMatch) {
      continue;
    }
    const candidatePath = path.join(archiveReal, entry.name);
    if (!isPathContainedWithin(candidatePath, archiveReal, platform)) {
      continue;
    }
    try {
      const info = await lstat(candidatePath);
      if (info.isSymbolicLink() || !info.isFile()) {
        continue;
      }
      archives.push({
        fileName: entry.name,
        date: dateMatch[1],
        sizeBytes: info.size,
        createdAt: info.mtime.toISOString(),
        createdAtDate: info.mtime,
        path: candidatePath,
      });
    } catch {
      // Archive vanished between readdir and lstat.
    }
  }

  archives.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.createdAtDate.getTime() - a.createdAtDate.getTime() ||
      b.fileName.localeCompare(a.fileName),
  );
  return archives;
}

function emptyBucket(): LogStorageBucketDto {
  return { fileCount: 0, totalBytes: 0 };
}

export async function buildServerLogStorage(
  profilesDir: string | null,
  archiveDir: string,
  now = new Date(),
  platform: NodeJS.Platform = process.platform,
): Promise<ServerLogStorageDto> {
  const [logs, archives] = await Promise.all([
    scanServerLogFiles(profilesDir, platform),
    scanServerLogArchives(archiveDir, platform),
  ]);

  const categories: Record<LogStorageCategory, LogStorageBucketDto> = {
    rpt: emptyBucket(),
    adm: emptyBucket(),
    script: emptyBucket(),
    crash: emptyBucket(),
    dump: emptyBucket(),
  };

  let hotCount = 0;
  let hotBytes = 0;
  for (const file of logs) {
    categories[file.category].fileCount += 1;
    categories[file.category].totalBytes += file.size;
    hotCount += 1;
    hotBytes += file.size;
  }

  let archiveBytes = 0;
  for (const archive of archives) {
    archiveBytes += archive.sizeBytes;
  }

  return {
    categories,
    hot: { fileCount: hotCount, totalBytes: hotBytes },
    archives: { fileCount: archives.length, totalBytes: archiveBytes },
    totalBytes: hotBytes + archiveBytes,
    scannedAt: now.toISOString(),
  };
}

function sumLogBytes(files: readonly DiscoveredLogFile[]): number {
  return files.reduce((sum, file) => sum + file.size, 0);
}

function sumArchiveBytes(archives: readonly DiscoveredArchiveFile[]): number {
  return archives.reduce((sum, archive) => sum + archive.sizeBytes, 0);
}

type LogRetentionRules = Pick<
  UpdateLogRetentionPolicyDto,
  'hotRetentionDays' | 'archiveEnabled' | 'archiveRetentionDays' | 'maxCrashDumps'
>;

function isPastArchiveRetention(
  date: string,
  retentionDays: number | null,
  nowMs: number,
): boolean {
  return (
    retentionDays !== null &&
    Date.parse(`${date}T23:59:59.999Z`) < nowMs - retentionDays * MS_PER_DAY
  );
}

// Unless stopped, keep each family's newest log and recent files (open handles: inodes, EBUSY).
function liveFileGuard(
  logs: readonly DiscoveredLogFile[],
  serverStopped: boolean,
  nowMs: number,
): (file: DiscoveredLogFile) => boolean {
  if (serverStopped) {
    return () => false;
  }
  const newestText = new Map<LogStorageCategory, string>();
  for (const file of logs) {
    if (file.category !== 'dump' && !newestText.has(file.category)) {
      newestText.set(file.category, file.name);
    }
  }
  return file =>
    file.modifiedAt.getTime() >= nowMs - ACTIVE_LOG_SAFETY_WINDOW_MS ||
    newestText.get(file.category) === file.name;
}

function planProfileFiles(
  logs: readonly DiscoveredLogFile[],
  rules: LogRetentionRules,
  serverStopped: boolean,
  nowMs: number,
) {
  const hotCutoffMs = nowMs - rules.hotRetentionDays * MS_PER_DAY;
  const isProtected = liveFileGuard(logs, serverStopped, nowMs);
  const logsToArchive: DiscoveredLogFile[] = [];
  const logsToDelete: DiscoveredLogFile[] = [];
  const dumpsToDelete: DiscoveredLogFile[] = [];
  let skippedActiveFiles = 0;
  let seenDumps = 0;

  // A log whose archive would be evicted in the same run is deleted directly.
  const listFor = (file: DiscoveredLogFile): DiscoveredLogFile[] | null => {
    if (file.category === 'dump') {
      seenDumps += 1;
      return seenDumps > rules.maxCrashDumps ? dumpsToDelete : null;
    }
    if (file.modifiedAt.getTime() >= hotCutoffMs) {
      return null;
    }
    const date = file.modifiedAt.toISOString().slice(0, 10);
    const keep =
      rules.archiveEnabled && !isPastArchiveRetention(date, rules.archiveRetentionDays, nowMs);
    return keep ? logsToArchive : logsToDelete;
  };

  for (const file of logs) {
    const list = listFor(file);
    if (!list) {
      continue;
    }
    if (isProtected(file)) {
      skippedActiveFiles += 1;
    } else {
      list.push(file);
    }
  }
  return { logsToArchive, logsToDelete, dumpsToDelete, skippedActiveFiles };
}

function planArchiveEviction(
  archives: readonly DiscoveredArchiveFile[],
  policy: UpdateLogRetentionPolicyDto,
  nowMs: number,
): DiscoveredArchiveFile[] {
  const evicted: DiscoveredArchiveFile[] = [];
  const retained: DiscoveredArchiveFile[] = [];
  for (const archive of archives) {
    const expired = isPastArchiveRetention(archive.date, policy.archiveRetentionDays, nowMs);
    (expired ? evicted : retained).push(archive);
  }

  if (policy.maxArchiveBytes !== null) {
    let retainedBytes = sumArchiveBytes(retained);
    // `retained` is sorted newest-first, so pop from the tail to evict oldest first.
    while (retainedBytes > policy.maxArchiveBytes) {
      const oldest = retained.pop();
      if (!oldest) {
        break;
      }
      retainedBytes -= oldest.sizeBytes;
      evicted.push(oldest);
    }
  }
  return evicted;
}

/** Pure dry-run planner: what to archive, delete, prune and evict under `policy`. */
export function planLogCleanup(params: {
  logs: readonly DiscoveredLogFile[];
  archives: readonly DiscoveredArchiveFile[];
  policy: UpdateLogRetentionPolicyDto;
  serverStopped: boolean;
  now?: Date;
}): LogCleanupPlan {
  const nowMs = (params.now ?? new Date()).getTime();
  const { logsToArchive, logsToDelete, dumpsToDelete, skippedActiveFiles } = planProfileFiles(
    params.logs,
    params.policy,
    params.serverStopped,
    nowMs,
  );
  const archivesToDelete = planArchiveEviction(params.archives, params.policy, nowMs);

  const logsToArchiveBytes = sumLogBytes(logsToArchive);
  const logsToDeleteBytes = sumLogBytes(logsToDelete);
  const dumpsToDeleteBytes = sumLogBytes(dumpsToDelete);
  const archivesToDeleteBytes = sumArchiveBytes(archivesToDelete);
  const estimatedReclaimableBytes =
    Math.round(logsToArchiveBytes * ESTIMATED_ZIP_SAVINGS_RATIO) +
    logsToDeleteBytes +
    dumpsToDeleteBytes +
    archivesToDeleteBytes;

  return {
    logsToArchive,
    logsToDelete,
    dumpsToDelete,
    archivesToDelete,
    preview: {
      serverStopped: params.serverStopped,
      logsToArchiveCount: logsToArchive.length,
      logsToArchiveBytes,
      logsToDeleteCount: logsToDelete.length,
      logsToDeleteBytes,
      dumpsToDeleteCount: dumpsToDelete.length,
      dumpsToDeleteBytes,
      archivesToDeleteCount: archivesToDelete.length,
      archivesToDeleteBytes,
      estimatedReclaimableBytes,
      skippedActiveFiles,
    },
  };
}
