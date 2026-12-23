import { eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { mkdir, open, readdir, rename, stat, statfs, unlink } from 'node:fs/promises';
import path from 'node:path';

import {
  type BackgroundTaskDto,
  isServerActiveStatus,
  SERVER_BACKUP_ID_REGEX,
  type ServerBackupDto,
} from '@aegis/api-contracts';
import { type DatabaseInstance, type Server, servers } from '@aegis/database';

import { countZipEntries, ZIP32_MAX_BYTES, ZIP32_MAX_ENTRIES } from '../archive/zip-reader';
import { A2sQueryError } from '../query/a2s-info';
import type { A2sQueryFn } from '../query/server-query.service';
import { safeRealpath } from '../server/server-path-safety';
import { ServiceError } from '../service-error';
import type { BackgroundTaskRegistry, TaskRunContext } from '../tasks/task-registry.service';

import { BACKUP_FORMAT_VERSION, verifyBackupArchive, writeBackupArchive } from './backup-archive';
import { findChangedFile, scanBackupSources } from './backup-sources';

const FREE_SPACE_MARGIN_BYTES = 512 * 1024 * 1024;
const TEMP_FILE_PATTERN = /^\.backup-.*\.tmp$/;

export interface ServerBackupDeps {
  db: DatabaseInstance['db'];
  taskRegistry: BackgroundTaskRegistry;
  backupRootDir: string;
  a2sQuery: A2sQueryFn;
  /** Records a `serverDZ.cfg` edited outside Aegis, which may name another mission. */
  configSync: { recordExternalChange(server: Server): void };
  logger: { warn(details: object, message: string): void };
  /** Test seams. */
  freeBytes?: (dir: string) => Promise<number>;
  maxBytes?: number;
}

async function freeDiskBytes(dir: string): Promise<number> {
  const info = await statfs(dir);
  return info.bavail * info.bsize;
}

/** `backup-20261223-101500-123Z.zip` */
function backupFileName(date: Date): string {
  return `backup-${date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '-')
    .replace('.', '-')}.zip`;
}

function createdAtFromName(name: string): string {
  return name.replace(
    /^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})Z\.zip$/,
    '$1-$2-$3T$4:$5:$6.$7Z',
  );
}

/** Makes the rename survive a power loss. Windows cannot open a folder for this. */
async function syncDirectory(dir: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(dir, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export class ServerBackupService {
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
      `"${server.name}" is running. Stop it before backing up.`,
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

  /** True while a backup reads the files this server uses, also for a record added meanwhile. */
  isLocked(serverId: string): boolean {
    const server = this.deps.db.select().from(servers).where(eq(servers.id, serverId)).get();
    return Boolean(
      server &&
      this.relatedServers(server).some(other => this.deps.taskRegistry.isServerBackingUp(other.id)),
    );
  }

  async create(server: Server): Promise<BackgroundTaskDto> {
    this.assertStopped(this.relatedServers(server));
    // Records an edited serverDZ.cfg first, so the current query port is the one probed.
    for (const other of this.relatedServers(server)) {
      this.deps.configSync.recordExternalChange(other);
    }
    for (const other of this.relatedServers(server)) {
      await this.assertNotAnswering(other);
    }
    // Read again with no await before the lock, so a start cannot slip in between.
    const current = this.relatedServers(server);
    this.assertStopped(current);
    const fresh = this.deps.db.select().from(servers).where(eq(servers.id, server.id)).get();
    if (!fresh) {
      throw new ServiceError(404, 'SERVER_NOT_FOUND', 'Server not found.');
    }

    return this.deps.taskRegistry.startBackupTask({
      serverId: fresh.id,
      lockedServerIds: current.map(other => other.id),
      label: `Backup ${fresh.name}`,
      run: ctx => this.run(fresh, ctx),
    });
  }

  private async run(server: Server, ctx: TaskRunContext): Promise<string> {
    ctx.updateProgress({ phase: 'scanning', percent: 0 });
    const sources = await scanBackupSources(server);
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
    if (freeBytes < totalBytes + FREE_SPACE_MARGIN_BYTES) {
      throw new ServiceError(
        422,
        'SERVER_BACKUP_NO_SPACE',
        'Not enough free disk space for a backup.',
      );
    }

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
    const fileName = backupFileName(createdAt);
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

      const changedFile = findChangedFile(sources, await scanBackupSources(server));
      if (changedFile) {
        throw new ServiceError(
          409,
          'SERVER_BACKUP_FILES_CHANGED',
          `'${changedFile}' changed while the backup was running.`,
          { params: { path: changedFile } },
        );
      }
      ctx.signal.throwIfAborted();
      ctx.commit();
      await rename(tmpPath, path.join(dir, fileName));
      await syncDirectory(dir);
      return `Backed up ${manifest.files.length} files of "${server.name}".`;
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
      });
    }
    return backups;
  }

  /** Deletes finished archives. One that is already gone counts as deleted. */
  async remove(serverId: string, ids: readonly string[]): Promise<number> {
    const dir = this.serverDir(serverId);
    const failed: string[] = [];
    let deleted = 0;
    for (const id of new Set(ids)) {
      // The id becomes a path: only a backup file name may pass.
      if (!SERVER_BACKUP_ID_REGEX.test(id)) continue;
      try {
        await unlink(path.join(dir, id));
        deleted += 1;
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
