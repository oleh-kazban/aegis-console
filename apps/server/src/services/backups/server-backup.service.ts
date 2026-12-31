import { eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import {
  copyFile,
  type FileHandle,
  link,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  stat,
  statfs,
  unlink,
  utimes,
} from 'node:fs/promises';
import path from 'node:path';

import {
  type BackgroundTaskDto,
  isServerActiveStatus,
  SERVER_BACKUP_ID_REGEX,
  type ServerBackupDto,
} from '@aegis/api-contracts';
import { type DatabaseInstance, type Server, servers } from '@aegis/database';

import { countZipEntries, ZIP32_MAX_BYTES, ZIP32_MAX_ENTRIES } from '../archive/zip-reader';
import type { AuditLog } from '../audit/audit-log.service';
import { A2sQueryError } from '../query/a2s-info';
import type { A2sQueryFn } from '../query/server-query.service';
import { isPathContainedWithin, safeRealpath } from '../server/server-path-safety';
import { ServiceError } from '../service-error';
import {
  type BackgroundTaskRegistry,
  type FileTaskKind,
  LOCK_ERRORS,
  type TaskPartialOutcome,
  type TaskRunContext,
} from '../tasks/task-registry.service';

import {
  BACKUP_FORMAT_VERSION,
  type BackupManifest,
  verifyBackupArchive,
  writeBackupArchive,
} from './backup-archive';
import {
  damaged,
  extractRoots,
  isSafeSegment,
  readRestorePlan,
  type RestorePlan,
} from './backup-restore';
import {
  type BackupSources,
  findChangedFile,
  readMissionTemplate,
  scanBackupSources,
  type ScanOptions,
  unreadable,
} from './backup-sources';
import {
  applySwap,
  hasPendingSwap,
  pendingSafetyBackupId,
  recoverSwap,
  removeSwapDir,
  stagedPath,
  SwapError,
  type SwapItem,
  type SwapOps,
  syncDirectory,
} from './file-swap';

const FREE_SPACE_MARGIN_BYTES = 512 * 1024 * 1024;
const TEMP_FILE_PATTERN = /^\.backup-.*\.tmp$/;
const STORAGE_FOLDER_PATTERN = /^storage_/i;
/** `link` error codes where a copy is needed instead. */
const NO_HARD_LINK_CODES = ['EPERM', 'ENOTSUP', 'ENOSYS', 'EXDEV', 'EMLINK'];

const BLOCK_REASONS: Record<FileTaskKind, string> = {
  server_backup: 'it is being backed up',
  server_restore: 'it is being restored',
  server_wipe: 'its world is being wiped',
};
type SafetySuffix = 'pre-restore' | 'pre-wipe';
type BackupSuffix = SafetySuffix | 'pre-restart';
/** The kinds that count towards "keep the latest N" and may be pruned. */
const PRUNABLE: readonly ServerBackupDto['reason'][] = ['manual', 'pre_restart'];

export interface ServerBackupDeps {
  db: DatabaseInstance['db'];
  taskRegistry: BackgroundTaskRegistry;
  backupRootDir: string;
  a2sQuery: A2sQueryFn;
  /** Records a `serverDZ.cfg` edited outside Aegis, which may name another mission. */
  configSync: { recordExternalChange(server: Server): void };
  audit: Pick<AuditLog, 'record'>;
  logger: { warn(details: object, message: string): void };
  /** Test seams. */
  freeBytes?: (dir: string) => Promise<number>;
  maxBytes?: number;
  swapOps?: SwapOps;
}

async function freeDiskBytes(dir: string): Promise<number> {
  const info = await statfs(dir);
  return info.bavail * info.bsize;
}

/** `backup-20261223-101500-123Z.zip`, or with the reason of a safety backup before `.zip`. */
function backupFileName(date: Date, suffix?: BackupSuffix): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace('T', '-').replace('.', '-');
  const tail = suffix ? `-${suffix}` : '';
  return `backup-${stamp}${tail}.zip`;
}

function createdAtFromName(name: string): string {
  return name.replace(
    /^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})Z.*$/,
    '$1-$2-$3T$4:$5:$6.$7Z',
  );
}

function reasonFromName(name: string): ServerBackupDto['reason'] {
  if (name.endsWith('-pre-restore.zip')) return 'pre_restore';
  if (name.endsWith('-pre-restart.zip')) return 'pre_restart';
  return name.endsWith('-pre-wipe.zip') ? 'pre_wipe' : 'manual';
}

function notFound(): ServiceError {
  return new ServiceError(404, 'SERVER_BACKUP_NOT_FOUND', 'Backup not found.');
}

function noSpace(): ServiceError {
  return new ServiceError(
    422,
    'SERVER_BACKUP_NO_SPACE',
    'Not enough free disk space for a backup.',
  );
}

/** The `storage_*` folders of a mission, as real paths relative to the install folder. */
async function storageFolders(installReal: string, mission: string): Promise<string[]> {
  const toName = (target: string): string =>
    path.relative(installReal, target).split(path.sep).join('/');
  const missionReal = await realpath(path.join(installReal, mission)).catch(err => {
    throw unreadable(mission, err);
  });
  if (!isPathContainedWithin(missionReal, installReal, process.platform)) {
    throw new ServiceError(
      422,
      'SERVER_BACKUP_UNSAFE_LINK',
      `'${mission}' points outside the install folder.`,
      { params: { path: mission } },
    );
  }
  const entries = await readdir(missionReal, { withFileTypes: true }).catch(err => {
    throw unreadable(mission, err);
  });
  const folders: string[] = [];
  for (const entry of entries) {
    if (!STORAGE_FOLDER_PATTERN.test(entry.name)) continue;
    const name = toName(path.join(missionReal, entry.name));
    if (entry.isSymbolicLink()) {
      throw new ServiceError(422, 'SERVER_LINKED_FOLDER', `'${name}' is a link.`, {
        params: { path: name },
      });
    }
    if (entry.isDirectory()) folders.push(name);
  }
  if (folders.length === 0) {
    throw new ServiceError(422, 'SERVER_WIPE_NOTHING', 'The mission has no storage folder.');
  }
  return folders;
}

/** Names the server file behind a failed unpack, or the backup when the archive failed. */
function unpackFailurePath(plan: RestorePlan, installReal: string, failed?: string): string {
  const name = failed ? path.relative(installReal, failed).split(path.sep).join('/') : '..';
  if (name.startsWith('..') || path.isAbsolute(name)) return path.basename(plan.archivePath);
  return name.replace(
    /^\.aegis-swap\/new\/(\d+)/,
    (staged, index: string) => plan.roots[Number(index)]?.target ?? staged,
  );
}

/** Puts the current profile logs into the staged profile folder, so a restore keeps them. */
async function carryLogs(
  plan: RestorePlan,
  installReal: string,
  sources: BackupSources,
): Promise<void> {
  const index = plan.roots.findIndex(root => root.name === plan.manifest.profiles);
  if (index < 0) return;
  const prefix = `${sources.profiles}/`;
  for (const log of sources.excluded) {
    if (!log.name.startsWith(prefix)) continue;
    const target = path.join(stagedPath(installReal, index), log.name.slice(prefix.length));
    try {
      await mkdir(path.dirname(target), { recursive: true });
      await unlink(target).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
      });
      await link(log.path, target).catch(async (err: NodeJS.ErrnoException) => {
        if (!NO_HARD_LINK_CODES.includes(err.code ?? '')) throw err;
        await copyFile(log.path, target);
        const modified = new Date(log.mtimeMs);
        await utimes(target, modified, modified);
      });
    } catch {
      throw new ServiceError(500, 'SERVER_SWAP_FAILED', `Could not keep '${log.name}'.`, {
        params: { path: log.name },
      });
    }
  }
}

export class ServerBackupService {
  /** `serverId/backupId` of the backups a running restore or wipe needs. */
  private readonly inUse = new Set<string>();

  constructor(private readonly deps: ServerBackupDeps) {}

  private serverDir(serverId: string): string {
    return path.join(this.deps.backupRootDir, serverId);
  }

  /** This server and every record that uses the same install folder, so the same files. */
  private relatedServers(server: Server): Server[] {
    const key = (installPath: string): string => {
      const real = safeRealpath(installPath) ?? path.resolve(installPath);
      return process.platform === 'win32' ? real.toLowerCase() : real;
    };
    const own = key(server.installPath);
    return this.deps.db
      .select()
      .from(servers)
      .all()
      .filter(other => other.id === server.id || key(other.installPath) === own);
  }

  private assertStopped(related: Server[]): void {
    const active = related.find(other => isServerActiveStatus(other.status));
    if (active) {
      throw this.notStopped(active);
    }
  }

  private notStopped(server: Server): ServiceError {
    return new ServiceError(
      409,
      'SERVER_BACKUP_NOT_STOPPED',
      `"${server.name}" is running. Stop it before backing up, restoring or wiping it.`,
      { params: { name: server.name } },
    );
  }

  /** A server started outside Aegis still answers on its query port. */
  private async assertNotAnswering(server: Server): Promise<void> {
    try {
      await this.deps.a2sQuery({ host: '127.0.0.1', port: server.queryPort });
    } catch (err) {
      if (!(err instanceof A2sQueryError)) throw err;
      if (err.code !== 'BAD_RESPONSE') return;
    }
    throw this.notStopped(server);
  }

  private find(serverId: string): Server | undefined {
    return this.deps.db.select().from(servers).where(eq(servers.id, serverId)).get();
  }

  /**
   * Why this server's files may not be used or changed now: a running backup, restore or wipe of
   * them (also for a record added meanwhile), or an unfinished file change.
   */
  blocker(serverId: string): ServiceError | null {
    const server = this.find(serverId);
    if (!server) return null;
    for (const other of this.relatedServers(server)) {
      const kind = this.deps.taskRegistry.lockingKind(other.id);
      if (!kind) continue;
      return new ServiceError(
        409,
        LOCK_ERRORS[kind].code,
        `"${server.name}" cannot be changed while ${BLOCK_REASONS[kind]}.`,
        { params: { name: server.name } },
      );
    }
    if (!hasPendingSwap(server.installPath)) return null;
    const backup = pendingSafetyBackupId(server.installPath) ?? '-';
    return new ServiceError(
      409,
      'SERVER_SWAP_INCOMPLETE',
      `A file change on "${server.name}" is unfinished. Safety backup: ${backup}.`,
      { params: { name: server.name, backup } },
    );
  }

  /** Finishes or undoes file changes a stopped or crashed Aegis left behind. */
  async recoverSwaps(): Promise<void> {
    const installs = new Set<string>();
    let records: Server[] = [];
    try {
      records = this.deps.db.select().from(servers).all();
    } catch (err) {
      // The app still starts, to report its health. A pending change keeps its server blocked.
      this.deps.logger.warn({ err }, 'Could not look for unfinished file changes');
    }
    for (const server of records) {
      if (!hasPendingSwap(server.installPath)) continue;
      const real = safeRealpath(server.installPath);
      if (real) installs.add(real);
    }
    for (const install of installs) {
      await recoverSwap(install, this.deps.swapOps).catch((err: unknown) =>
        this.deps.logger.warn({ err }, 'Could not recover an unfinished file change'),
      );
    }
  }

  /** Checks that the server is idle, then registers the task that locks its files. */
  private async startExclusive<T>(
    server: Server,
    kind: FileTaskKind,
    prepare: (current: Server) => Promise<T>,
    run: (
      current: Server,
      ctx: TaskRunContext,
      prepared: T,
    ) => Promise<string | TaskPartialOutcome>,
  ): Promise<BackgroundTaskDto> {
    this.assertStopped(this.relatedServers(server));
    // Records an edited serverDZ.cfg first, so the current query port is the one probed.
    for (const other of this.relatedServers(server)) {
      this.deps.configSync.recordExternalChange(other);
    }
    for (const other of this.relatedServers(server)) {
      await this.assertNotAnswering(other);
    }
    const probed = this.find(server.id);
    if (!probed) {
      throw new ServiceError(404, 'SERVER_NOT_FOUND', 'Server not found.');
    }
    const blocked = this.blocker(server.id);
    if (blocked) throw blocked;
    const prepared = await prepare(probed);

    // Read again with no await before the lock, so a start cannot slip in between.
    const current = this.relatedServers(server);
    this.assertStopped(current);
    const late = this.blocker(server.id);
    if (late) throw late;
    const fresh = this.find(server.id);
    if (!fresh) {
      throw new ServiceError(404, 'SERVER_NOT_FOUND', 'Server not found.');
    }

    const label = { server_backup: 'Backup', server_restore: 'Restore', server_wipe: 'Wipe' }[kind];
    return this.deps.taskRegistry.startBackupTask({
      kind,
      serverId: fresh.id,
      serverName: fresh.name,
      lockedServerIds: current.map(other => other.id),
      label: `${label} ${fresh.name}`,
      run: ctx => run(fresh, ctx, prepared),
    });
  }

  async create(server: Server): Promise<BackgroundTaskDto> {
    return this.startExclusive(
      server,
      'server_backup',
      async () => undefined,
      (fresh, ctx) => this.runBackup(fresh, ctx),
    );
  }

  /** A manual or before-restart backup, followed by the retention of the server. */
  private async runBackup(
    server: Server,
    ctx: TaskRunContext,
    suffix?: 'pre-restart',
  ): Promise<string | TaskPartialOutcome> {
    const { id, manifest } = await this.writeBackup(server, ctx, {
      suffix,
      commit: () => ctx.commit(),
    });
    const left = await this.prune(server, id);
    const message = `Backed up ${manifest.files.length} files of "${server.name}".`;
    if (left.length === 0) return message;
    return { message: `${message} Could not delete ${left.join(', ')}.`, partial: true };
  }

  /**
   * The backup of a scheduled restart. Never rejects: the server starts whatever happens here. A
   * failure, also to start, ends as a failed task (which the web reports) and an audit record.
   */
  async backupBeforeRestart(serverId: string): Promise<void> {
    try {
      const server = this.find(serverId);
      if (!server) return;
      let task: BackgroundTaskDto;
      try {
        task = await this.startExclusive(
          server,
          'server_backup',
          async () => undefined,
          (fresh, ctx) => this.runBackup(fresh, ctx, 'pre-restart'),
        );
      } catch (err) {
        task = this.deps.taskRegistry.startBackupTask({
          kind: 'server_backup',
          serverId,
          serverName: server.name,
          lockedServerIds: [],
          label: `Backup ${server.name}`,
          run: async () => {
            throw err;
          },
        });
      }
      const done = await this.deps.taskRegistry.whenFinished(task.id);
      if (done.state !== 'failed') return;
      const reason = `${done.errorCode}: ${done.message}`;
      this.deps.logger.warn({ serverId, reason }, 'Backup before the restart failed');
      this.deps.audit.record({
        action: 'scheduledBackupFailed',
        actorType: 'system',
        serverId,
        serverName: server.name,
        details: { reason },
      });
    } catch (err) {
      this.deps.logger.warn({ err, serverId }, 'Backup before the restart failed');
    }
  }

  keepLast(serverId: string): number | null {
    return this.find(serverId)?.backupKeepLast ?? null;
  }

  /** Takes effect after the next successful backup; deletes nothing now. */
  setKeepLast(serverId: string, value: number | null): void {
    this.deps.db
      .update(servers)
      .set({ backupKeepLast: value })
      .where(eq(servers.id, serverId))
      .run();
  }

  /**
   * Deletes what retention no longer keeps, the new backup counted in and never a candidate. Never
   * throws, and returns the names it could not delete.
   */
  private async prune(server: Server, newId: string): Promise<string[]> {
    try {
      const keep = this.keepLast(server.id);
      if (keep === null) return [];
      // File names only: `list` would open every archive.
      const old = (await readdir(this.serverDir(server.id)))
        .filter(
          name =>
            name !== newId &&
            SERVER_BACKUP_ID_REGEX.test(name) &&
            PRUNABLE.includes(reasonFromName(name)),
        )
        .sort((a, b) => b.localeCompare(a))
        .slice(keep - 1);
      await this.remove(server.id, old, id =>
        this.deps.audit.record({
          action: 'backupPrune',
          actorType: 'system',
          serverId: server.id,
          serverName: server.name,
          target: id,
        }),
      );
      return [];
    } catch (err) {
      this.deps.logger.warn({ err }, 'Could not delete old backups');
      const names = err instanceof ServiceError ? err.params?.name : undefined;
      return typeof names === 'string' ? [names] : [];
    }
  }

  /** Opens a listed backup for a download; the caller closes the handle. */
  async openDownload(
    serverId: string,
    backupId: string,
  ): Promise<{ handle: FileHandle; sizeBytes: number }> {
    // The id becomes a path: only a backup file name may pass.
    if (!SERVER_BACKUP_ID_REGEX.test(backupId)) throw notFound();
    const handle = await open(path.join(this.serverDir(serverId), backupId), 'r').catch(
      (err: NodeJS.ErrnoException) => {
        throw err.code === 'ENOENT' || err.code === 'EISDIR' ? notFound() : err;
      },
    );
    const info = await handle.stat();
    if (!info.isFile()) {
      await handle.close();
      throw notFound();
    }
    return { handle, sizeBytes: info.size };
  }

  async restore(server: Server, backupId: string): Promise<BackgroundTaskDto> {
    return this.startExclusive(
      server,
      'server_restore',
      async current => {
        if (!SERVER_BACKUP_ID_REGEX.test(backupId)) {
          throw notFound();
        }
        return readRestorePlan(path.join(this.serverDir(current.id), backupId), current);
      },
      (fresh, ctx, plan) => this.runRestore(fresh, ctx, backupId, plan),
    );
  }

  async wipe(server: Server): Promise<BackgroundTaskDto> {
    return this.startExclusive(
      server,
      'server_wipe',
      async current => {
        const installReal = await realpath(current.installPath).catch(err => {
          throw unreadable(current.installPath, err);
        });
        const template = readMissionTemplate(installReal, process.platform);
        if (!isSafeSegment(template, process.platform)) {
          throw unreadable('serverDZ.cfg', new Error('It names no mission template.'));
        }
        await storageFolders(installReal, `mpmissions/${template}`);
      },
      (fresh, ctx) => this.runWipe(fresh, ctx),
    );
  }

  private async runRestore(
    server: Server,
    ctx: TaskRunContext,
    backupId: string,
    plan: RestorePlan,
  ): Promise<string> {
    const protectedId = `${server.id}/${backupId}`;
    this.inUse.add(protectedId);
    const installReal = await realpath(server.installPath).catch(err => {
      this.inUse.delete(protectedId);
      throw unreadable(server.installPath, err);
    });
    let safetyId: string | undefined;
    let swapping = false;
    try {
      await this.unpack(plan, installReal, ctx);
      const safety = await this.writeBackup(server, ctx, {
        suffix: 'pre-restore',
        scanOptions: { extraMissions: plan.manifest.missions, allowMissing: true },
      });
      safetyId = safety.id;
      await carryLogs(plan, installReal, safety.sources);
      // A late cancel must still remove the unpacked copy: no await from here to the swap.
      ctx.signal.throwIfAborted();
      swapping = true;
      await this.swap(server, ctx, {
        installReal,
        items: plan.roots,
        safetyBackupId: safety.id,
        phase: 'replacing',
      });
    } finally {
      // Once the swap has begun, only its recovery may remove the swap folder.
      if (!swapping) {
        await removeSwapDir(installReal).catch((err: unknown) =>
          this.deps.logger.warn({ err }, 'Could not remove the unpacked backup'),
        );
      }
      this.inUse.delete(protectedId);
      if (safetyId) this.inUse.delete(`${server.id}/${safetyId}`);
    }
    this.syncAfterRestore(server, plan.manifest);
    return `Restored "${server.name}".`;
  }

  private async unpack(plan: RestorePlan, installReal: string, ctx: TaskRunContext): Promise<void> {
    ctx.updateProgress({ phase: 'unpacking', percent: 0 });
    const totalBytes = plan.manifest.files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > ZIP32_MAX_BYTES) throw damaged();
    const freeBytes = await (this.deps.freeBytes ?? freeDiskBytes)(installReal);
    if (freeBytes < totalBytes + FREE_SPACE_MARGIN_BYTES) throw noSpace();
    let done = 0;
    try {
      await extractRoots(plan, installReal, ctx.signal, bytes => {
        done += bytes;
        ctx.updateProgress({
          percent: Math.min(99, Math.floor((done * 100) / Math.max(1, totalBytes))),
        });
      });
    } catch (err) {
      if (ctx.signal.aborted || err instanceof ServiceError) throw err;
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw noSpace();
      throw new ServiceError(500, 'SERVER_SWAP_FAILED', 'Could not unpack the backup.', {
        params: {
          path: unpackFailurePath(plan, installReal, (err as NodeJS.ErrnoException).path),
        },
      });
    }
  }

  private async runWipe(server: Server, ctx: TaskRunContext): Promise<string> {
    const installReal = await realpath(server.installPath);
    const safety = await this.writeBackup(server, ctx, { suffix: 'pre-wipe' });
    try {
      // Listed again, from the mission the safety backup holds.
      const items = (await storageFolders(installReal, safety.manifest.mission)).map(target => ({
        target,
        staged: false,
      }));
      await this.swap(server, ctx, {
        installReal,
        items,
        safetyBackupId: safety.id,
        phase: 'deleting',
      });
    } finally {
      this.inUse.delete(`${server.id}/${safety.id}`);
    }
    return `Wiped the world of "${server.name}".`;
  }

  /** The point of no return: from here the task cannot be cancelled. */
  private async swap(
    server: Server,
    ctx: TaskRunContext,
    {
      installReal,
      items,
      safetyBackupId,
      phase,
    }: {
      installReal: string;
      items: readonly SwapItem[];
      safetyBackupId: string;
      phase: 'replacing' | 'deleting';
    },
  ): Promise<void> {
    ctx.signal.throwIfAborted();
    ctx.commit();
    ctx.updateProgress({ phase, percent: null });
    try {
      const leftover = await applySwap(
        installReal,
        items.map(({ target, staged }) => ({ target, staged })),
        safetyBackupId,
        this.deps.swapOps,
      );
      if (leftover) {
        this.deps.logger.warn(
          { err: leftover },
          'Could not remove the swap folder; the server stays blocked until Aegis restarts',
        );
      }
    } catch (err) {
      if (!(err instanceof SwapError)) throw err;
      this.deps.logger.warn({ err }, 'Could not change the server files');
      if (err.rolledBack) {
        throw new ServiceError(500, 'SERVER_SWAP_FAILED', err.message, {
          params: { path: err.path },
        });
      }
      throw new ServiceError(
        500,
        'SERVER_SWAP_INCOMPLETE',
        `A file change on "${server.name}" is unfinished. Safety backup: ${safetyBackupId}.`,
        { params: { name: server.name, backup: safetyBackupId } },
      );
    }
  }

  /** The files are already in place, so a failure here is only logged. */
  private syncAfterRestore(server: Server, manifest: BackupManifest): void {
    for (const other of this.relatedServers(server)) {
      try {
        const missionPath = manifest.mission;
        if (missionPath && other.missionPath.replace(/\\/g, '/') !== missionPath) {
          this.deps.db
            .update(servers)
            .set({ missionPath, updatedAt: new Date() })
            .where(eq(servers.id, other.id))
            .run();
        }
        this.deps.configSync.recordExternalChange(this.find(other.id) ?? other);
      } catch (err) {
        this.deps.logger.warn({ err }, 'Could not record the restored server settings');
      }
    }
  }

  /**
   * Writes and verifies one archive of the server's files. `commit` is called right before the
   * archive gets its final name, when nothing else follows it. A safety backup is protected from
   * deletion until the caller releases it.
   */
  private async writeBackup(
    server: Server,
    ctx: TaskRunContext,
    {
      suffix,
      scanOptions,
      commit,
    }: { suffix?: BackupSuffix; scanOptions?: ScanOptions; commit?: () => void },
  ): Promise<{ id: string; manifest: BackupManifest; sources: BackupSources }> {
    ctx.updateProgress({ phase: 'scanning', percent: 0 });
    const sources = await scanBackupSources(server, process.platform, scanOptions);
    const totalBytes = sources.files.reduce((sum, file) => sum + file.size, 0);
    const maxBytes = this.deps.maxBytes ?? ZIP32_MAX_BYTES;
    // One entry is the manifest.
    if (totalBytes > maxBytes || sources.files.length >= ZIP32_MAX_ENTRIES) {
      throw new ServiceError(
        422,
        'SERVER_BACKUP_TOO_LARGE',
        'The server files do not fit into one backup archive.',
      );
    }

    const dir = this.serverDir(server.id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const freeBytes = await (this.deps.freeBytes ?? freeDiskBytes)(dir);
    if (freeBytes < totalBytes + FREE_SPACE_MARGIN_BYTES) throw noSpace();

    // Writing and reading back each count as half of the work.
    let done = 0;
    let percent = 0;
    const step = (phase: string) => ({
      signal: ctx.signal,
      onBytes: (bytes: number) => {
        done += bytes;
        const next = Math.min(99, Math.floor((done * 50) / Math.max(1, totalBytes)));
        if (next === percent) return;
        percent = next;
        ctx.updateProgress({ phase, percent });
      },
    });

    const createdAt = new Date();
    const fileName = backupFileName(createdAt, suffix);
    // A before-restart backup stays deletable, like a manual one.
    if (suffix && suffix !== 'pre-restart') this.inUse.add(`${server.id}/${fileName}`);
    const tmpPath = path.join(dir, `.${fileName}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      ctx.updateProgress({ phase: 'archiving' });
      const manifest = await writeBackupArchive(
        tmpPath,
        sources,
        {
          formatVersion: BACKUP_FORMAT_VERSION,
          serverId: server.id,
          serverName: server.name,
          createdAt: createdAt.toISOString(),
        },
        step('archiving'),
      );
      ctx.updateProgress({ phase: 'verifying' });
      await verifyBackupArchive(tmpPath, manifest, step('verifying'));

      const changedFile = findChangedFile(
        sources,
        await scanBackupSources(server, process.platform, scanOptions),
      );
      if (changedFile) {
        throw new ServiceError(
          409,
          'SERVER_BACKUP_FILES_CHANGED',
          `'${changedFile}' changed while the backup was running.`,
          { params: { path: changedFile } },
        );
      }
      ctx.signal.throwIfAborted();
      commit?.();
      await rename(tmpPath, path.join(dir, fileName));
      await syncDirectory(dir);
      return { id: fileName, manifest, sources };
    } catch (err) {
      this.inUse.delete(`${server.id}/${fileName}`);
      throw err;
    } finally {
      // After a successful rename there is nothing left to remove.
      await unlink(tmpPath).catch(() => undefined);
    }
  }

  /** Newest first. Only verified archives carry a final name. */
  async list(serverId: string): Promise<ServerBackupDto[]> {
    const dir = this.serverDir(serverId);
    const names = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return [];
      throw err;
    });
    const backups: ServerBackupDto[] = [];
    for (const name of names
      .filter(entry => SERVER_BACKUP_ID_REGEX.test(entry))
      .sort((a, b) => a.localeCompare(b))
      .reverse()) {
      const filePath = path.join(dir, name);
      // Deleted between the folder listing and here.
      const info = await stat(filePath).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return null;
        throw err;
      });
      if (!info) continue;
      const entries = await countZipEntries(filePath);
      backups.push({
        id: name,
        createdAt: createdAtFromName(name),
        sizeBytes: info.size,
        fileCount: entries === null ? null : Math.max(0, entries - 1),
        reason: reasonFromName(name),
      });
    }
    return backups;
  }

  /**
   * Deletes finished archives. One that is already gone counts as deleted. `onDeleted` hears of each
   * file as it goes, also when the call ends in an error.
   */
  async remove(
    serverId: string,
    ids: readonly string[],
    onDeleted?: (id: string) => void,
  ): Promise<number> {
    const dir = this.serverDir(serverId);
    const failed: string[] = [];
    const kept: string[] = [];
    const server = this.find(serverId);
    const pending = server ? pendingSafetyBackupId(server.installPath) : null;
    let deleted = 0;
    for (const id of new Set(ids)) {
      // The id becomes a path: only a backup file name may pass.
      if (!SERVER_BACKUP_ID_REGEX.test(id)) continue;
      if (id === pending || this.inUse.has(`${serverId}/${id}`)) {
        kept.push(id);
        continue;
      }
      try {
        await unlink(path.join(dir, id));
        deleted += 1;
        onDeleted?.(id);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        this.deps.logger.warn({ err }, 'Could not delete a backup');
        failed.push(id);
      }
    }
    if (failed.length > 0) {
      throw new ServiceError(
        500,
        'SERVER_BACKUP_DELETE_FAILED',
        `Could not delete ${failed.join(', ')}.`,
        { params: { name: failed.join(', ') } },
      );
    }
    if (kept.length > 0) {
      throw new ServiceError(
        409,
        'SERVER_BACKUP_IN_USE',
        `${kept.join(', ')} is needed by a file change and was not deleted.`,
        { params: { name: kept.join(', ') } },
      );
    }
    return deleted;
  }

  /** Removes half-written archives left by a stopped or crashed Aegis. */
  async removeLeftovers(): Promise<void> {
    const missing = (err: NodeJS.ErrnoException): string[] => {
      if (err.code !== 'ENOENT') {
        this.deps.logger.warn({ err }, 'Could not look for unfinished backups');
      }
      return [];
    };
    for (const serverId of await readdir(this.deps.backupRootDir).catch(missing)) {
      const dir = this.serverDir(serverId);
      for (const name of await readdir(dir).catch(missing)) {
        if (!TEMP_FILE_PATTERN.test(name)) continue;
        await unlink(path.join(dir, name)).catch((err: unknown) =>
          this.deps.logger.warn({ err }, 'Could not remove an unfinished backup'),
        );
      }
    }
  }
}
