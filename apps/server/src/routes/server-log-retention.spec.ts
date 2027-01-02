import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { zipSync } from 'fflate';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deleteLogArchiveResponseSchema,
  LOG_RETENTION_DEFAULTS,
  logCleanupPreviewSchema,
  logCleanupSummarySchema,
  logRetentionPolicySchema,
  restoreLogArchiveResponseSchema,
  serverLogArchivesResponseSchema,
  serverLogStorageSchema,
} from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import { buildApp } from '../app/app';
import { loadEnv } from '../config/env';
import { FakeProcessManager } from '../services/server/__fixtures__/fake-process-manager';
import type * as PathSafety from '../services/server/server-path-safety';

const contained = vi.hoisted(() => ({ value: true }));
vi.mock('../services/server/server-path-safety', async importOriginal => {
  const actual = await importOriginal<typeof PathSafety>();
  return {
    ...actual,
    isPathContainedWithin: (...args: Parameters<typeof actual.isPathContainedWithin>) =>
      contained.value && actual.isPathContainedWithin(...args),
  };
});

const SERVER_ID = '66666666-6666-4666-a666-666666666666';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

let installDir: string;
let profilesDir: string;
let dataDir: string;
let db: DatabaseInstance;
let app: FastifyInstance;
let token: string;

beforeEach(async () => {
  installDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-ret-install-'));
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-ret-data-'));
  profilesDir = path.join(installDir, 'profiles');
  db = initDatabase({ dbPath: ':memory:' });
  const now = new Date();
  db.db
    .insert(servers)
    .values({
      id: SERVER_ID,
      name: 'Retention Target',
      installPath: installDir,
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      status: 'stopped',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  app = buildApp({
    config: loadEnv({
      SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
      DSM_DATA_DIR: dataDir,
      LOG_LEVEL: 'silent',
    }),
    db,
    processManager: new FakeProcessManager(),
  });
  await app.ready();
  token = signSession(app, { sub: 'admin-id', role: 'admin' }).accessToken;
});

afterEach(async () => {
  await app.close();
  db.close();
  fs.rmSync(installDir, { recursive: true, force: true });
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function writeProfileFile(name: string, content: string | Buffer, ageDays: number): void {
  fs.mkdirSync(profilesDir, { recursive: true });
  const filePath = path.join(profilesDir, name);
  fs.writeFileSync(filePath, content);
  const mtime = new Date(Date.now() - ageDays * MS_PER_DAY);
  fs.utimesSync(filePath, mtime, mtime);
}

describe('server log retention routes (DSM-00383)', () => {
  it('returns 401 without authentication', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/storage`,
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns live storage breakdown across DayZ log categories and archives', async () => {
    writeProfileFile('DayZServer_x64_2026-12-01.RPT', 'a'.repeat(200), 15);
    writeProfileFile('DayZServer_x64_2026-12-16.ADM', 'b'.repeat(80), 1);
    writeProfileFile('crash_2026-12-01.mdmp', Buffer.alloc(1024), 15);

    const archiveDir = path.join(app.dataPaths.logArchives, SERVER_ID);
    fs.mkdirSync(archiveDir, { recursive: true });
    fs.writeFileSync(path.join(archiveDir, 'logs-2026-11-01.zip'), Buffer.alloc(512));

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/storage`,
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = serverLogStorageSchema.parse(res.json());
    expect(body.categories.rpt).toEqual({ fileCount: 1, totalBytes: 200 });
    expect(body.categories.adm).toEqual({ fileCount: 1, totalBytes: 80 });
    expect(body.categories.dump).toEqual({ fileCount: 1, totalBytes: 1024 });
    expect(body.hot).toEqual({ fileCount: 3, totalBytes: 1304 });
    expect(body.archives).toEqual({ fileCount: 1, totalBytes: 512 });
    expect(body.totalBytes).toBe(1816);
  });

  it('previews cleanup with saved defaults, optional policy override, and live-server safety guard', async () => {
    writeProfileFile('only-old.RPT', 'x'.repeat(1000), 10);
    writeProfileFile('old.ADM', 'y'.repeat(500), 10);

    // 1. Stopped server with default policy (hotRetentionDays=7, archiveEnabled=true)
    const stoppedRes = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup/preview`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(stoppedRes.statusCode).toBe(200);
    const stoppedPreview = logCleanupPreviewSchema.parse(stoppedRes.json());
    expect(stoppedPreview.serverStopped).toBe(true);
    expect(stoppedPreview.logsToArchiveCount).toBe(2);
    expect(stoppedPreview.skippedActiveFiles).toBe(0);

    // 2. Policy override: archiveEnabled=false -> logsToDeleteCount=2
    const overrideRes = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup/preview`,
      headers: { authorization: `Bearer ${token}` },
      payload: { ...LOG_RETENTION_DEFAULTS, archiveEnabled: false },
    });
    expect(overrideRes.statusCode).toBe(200);
    const overridePreview = logCleanupPreviewSchema.parse(overrideRes.json());
    expect(overridePreview.logsToArchiveCount).toBe(0);
    expect(overridePreview.logsToDeleteCount).toBe(2);

    // 3. Running server protects the newest file of each family
    db.db.update(servers).set({ status: 'running' }).where(eq(servers.id, SERVER_ID)).run();

    const runningRes = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup/preview`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(runningRes.statusCode).toBe(200);
    const runningPreview = logCleanupPreviewSchema.parse(runningRes.json());
    expect(runningPreview.serverStopped).toBe(false);
    expect(runningPreview.logsToArchiveCount).toBe(0);
    expect(runningPreview.skippedActiveFiles).toBe(2);

    // 4. Invalid policy override returns 400
    const badRes = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup/preview`,
      headers: { authorization: `Bearer ${token}` },
      payload: { ...LOG_RETENTION_DEFAULTS, hotRetentionDays: 0 },
    });
    expect(badRes.statusCode).toBe(400);
  });

  it('reads defaults, updates retention policy, and runs manual cleanup persisting lastRunSummary', async () => {
    const initialRes = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/retention`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(initialRes.statusCode).toBe(200);
    const initial = logRetentionPolicySchema.parse(initialRes.json());
    expect(initial.enabled).toBe(false);
    expect(initial.hotRetentionDays).toBe(7);
    expect(initial.lastRunAt).toBeNull();

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/servers/${SERVER_ID}/logs/retention`,
      headers: { authorization: `Bearer ${token}` },
      payload: { ...LOG_RETENTION_DEFAULTS, enabled: true, hotRetentionDays: 5, maxCrashDumps: 1 },
    });
    expect(updateRes.statusCode).toBe(200);
    const updated = logRetentionPolicySchema.parse(updateRes.json());
    expect(updated.enabled).toBe(true);
    expect(updated.hotRetentionDays).toBe(5);
    expect(updated.maxCrashDumps).toBe(1);

    writeProfileFile('old_log.RPT', 'line\n'.repeat(200), 8);
    writeProfileFile('fresh_log.RPT', 'keep', 1);

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(runRes.statusCode).toBe(200);
    const summary = logCleanupSummarySchema.parse(runRes.json());
    expect(summary.trigger).toBe('manual');
    expect(summary.archivedFiles).toBe(1);
    expect(summary.archivesCreated).toBe(1);

    // Persisted lastRunAt & lastRunSummary are returned on subsequent GET /retention.
    const afterRes = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/retention`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(afterRes.statusCode).toBe(200);
    const after = logRetentionPolicySchema.parse(afterRes.json());
    expect(after.lastRunAt).toBe(summary.completedAt);
    expect(after.lastRunSummary?.archivedFiles).toBe(1);
  });

  it('lists, downloads, and deletes historical archives while rejecting invalid filenames (DSM-00385)', async () => {
    const archiveDir = path.join(app.dataPaths.logArchives, SERVER_ID);
    fs.mkdirSync(archiveDir, { recursive: true });
    const zipBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    fs.writeFileSync(path.join(archiveDir, 'logs-2026-12-10.zip'), zipBytes);
    fs.writeFileSync(path.join(archiveDir, 'logs-2026-12-12.zip'), Buffer.alloc(128));

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    const list = serverLogArchivesResponseSchema.parse(listRes.json());
    expect(list.archives.map(a => a.fileName)).toEqual([
      'logs-2026-12-12.zip',
      'logs-2026-12-10.zip',
    ]);
    expect(list.totalBytes).toBe(128 + zipBytes.length);

    const dlRes = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-10.zip/download`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(dlRes.statusCode).toBe(200);
    expect(dlRes.headers['content-type']).toBe('application/zip');
    expect(dlRes.headers['content-disposition']).toBe('attachment; filename="logs-2026-12-10.zip"');
    expect(dlRes.rawPayload).toEqual(zipBytes);

    // Reject traversal and non-matching archive filenames
    const badDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/not-an-archive.zip/download`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(badDownload.statusCode).toBe(400);

    const missingDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-01-01.zip`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(missingDelete.statusCode).toBe(404);

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-10.zip`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteLogArchiveResponseSchema.parse(deleteRes.json())).toEqual({
      deleted: true,
      fileName: 'logs-2026-12-10.zip',
    });
    expect(fs.existsSync(path.join(archiveDir, 'logs-2026-12-10.zip'))).toBe(false);
  });

  it.each([
    ['GET', 'logs/storage'],
    ['GET', 'logs/retention'],
    ['PUT', 'logs/retention'],
    ['POST', 'logs/cleanup/preview'],
    ['POST', 'logs/cleanup'],
    ['GET', 'logs/archives'],
    ['GET', 'logs/archives/logs-2026-12-09.zip/download'],
    ['POST', 'logs/archives/logs-2026-12-09.zip/restore'],
    ['DELETE', 'logs/archives/logs-2026-12-09.zip'],
  ] as const)('refuses a non-admin with 403: %s %s', async (method, route) => {
    const viewer = signSession(app, { sub: 'viewer-id', role: 'viewer' }).accessToken;
    const res = await app.inject({
      method,
      url: `/api/v1/servers/${SERVER_ID}/${route}`,
      headers: { authorization: `Bearer ${viewer}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ errorCode: 'AUTH_FORBIDDEN_ADMIN_REQUIRED' });
  });

  it.each([
    ['GET', 'logs/storage'],
    ['GET', 'logs/retention'],
    ['PUT', 'logs/retention'],
    ['POST', 'logs/cleanup/preview'],
    ['POST', 'logs/cleanup'],
    ['GET', 'logs/archives'],
    ['GET', 'logs/archives/logs-2026-12-09.zip/download'],
    ['POST', 'logs/archives/logs-2026-12-09.zip/restore'],
    ['DELETE', 'logs/archives/logs-2026-12-09.zip'],
  ] as const)('answers 404 for an unknown server: %s %s', async (method, route) => {
    const res = await app.inject({
      method,
      url: `/api/v1/servers/77777777-7777-4777-a777-777777777777/${route}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it.each([
    ['GET', 'logs/storage'],
    ['POST', 'logs/cleanup/preview'],
  ] as const)('refuses a profiles path outside the install: %s %s', async (method, route) => {
    db.db.update(servers).set({ profilePath: '../outside' }).where(eq(servers.id, SERVER_ID)).run();
    const res = await app.inject({
      method,
      url: `/api/v1/servers/${SERVER_ID}/${route}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });

  /** Points the profile path at a real folder outside the install. */
  function useOutsideProfiles(): string {
    const outside = path.join(dataDir, 'outside');
    fs.mkdirSync(outside);
    db.db
      .update(servers)
      .set({ profilePath: path.relative(installDir, outside) })
      .where(eq(servers.id, SERVER_ID))
      .run();
    return outside;
  }

  function writeOldFile(filePath: string, content = 'x'): void {
    fs.writeFileSync(filePath, content);
    const mtime = new Date(Date.now() - 20 * MS_PER_DAY);
    fs.utimesSync(filePath, mtime, mtime);
  }

  const post = (route: string) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/${route}`,
      headers: { authorization: `Bearer ${token}` },
    });

  it('runs on the install folder with an invalid profiles path, answering 200 with errors', async () => {
    const outside = useOutsideProfiles();
    writeOldFile(path.join(outside, 'keep.RPT'));
    writeOldFile(path.join(installDir, 'server_console.log'), 'passwordAdmin=hunter2');

    const res = await post('logs/cleanup');

    expect(res.statusCode).toBe(200);
    const summary = logCleanupSummarySchema.parse(res.json());
    expect(summary.archivedFiles).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(fs.readdirSync(outside)).toEqual(['keep.RPT']);
    expect(res.body).not.toContain('hunter2');
  });

  it('answers 200 to a restore with an invalid profiles path, failing its entries', async () => {
    const outside = useOutsideProfiles();
    writeArchive(
      'logs-2026-12-09.zip',
      zipSync({
        'a.ADM': new TextEncoder().encode('x'),
        'install/b.ADM': new TextEncoder().encode('y'),
      }),
    );

    const res = await post('logs/archives/logs-2026-12-09.zip/restore');

    expect(res.statusCode).toBe(200);
    const body = restoreLogArchiveResponseSchema.parse(res.json());
    expect(body.restoredFolders).toEqual(['install']);
    expect(body.errors).toHaveLength(1);
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(fs.existsSync(path.join(installDir, 'b.ADM'))).toBe(true);
    expect(fs.existsSync(path.join(installDir, 'profiles', 'a.ADM'))).toBe(false);
  });

  it('counts and previews both folders, also for a second server on the same install', async () => {
    const otherId = '88888888-8888-4888-a888-888888888888';
    const [row] = db.db.select().from(servers).all();
    db.db
      .insert(servers)
      .values({ ...row, id: otherId, name: 'Neighbour', profilePath: 'neighbour' })
      .run();
    writeOldFile(path.join(installDir, 'error_2026-12-01.log'), 'abc');
    writeProfileFile('warning_2026-12-01.log', 'de', 20);

    const storage = async (id: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/servers/${id}/logs/storage`,
        headers: { authorization: `Bearer ${token}` },
      });
      return serverLogStorageSchema.parse(res.json());
    };
    const preview = logCleanupPreviewSchema.parse((await post('logs/cleanup/preview')).json());

    expect((await storage(SERVER_ID)).hot).toEqual({ fileCount: 2, totalBytes: 5 });
    expect((await storage(otherId)).hot).toEqual({ fileCount: 1, totalBytes: 3 });
    expect(preview).toMatchObject({ logsToArchiveCount: 2, serverStopped: true });
  });

  it('previews install files as protected while a neighbour on the install runs', async () => {
    const [row] = db.db.select().from(servers).all();
    db.db
      .insert(servers)
      .values({
        ...row,
        id: '88888888-8888-4888-a888-888888888888',
        name: 'Neighbour',
        profilePath: 'neighbour',
        status: 'running',
      })
      .run();
    writeOldFile(path.join(installDir, 'server_console.log'));

    const preview = logCleanupPreviewSchema.parse((await post('logs/cleanup/preview')).json());

    expect(preview).toMatchObject({
      serverStopped: false,
      logsToArchiveCount: 0,
      skippedActiveFiles: 1,
    });
  });

  it('rejects an invalid retention update with 400 and keeps the saved policy', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/servers/${SERVER_ID}/logs/retention`,
      headers: { authorization: `Bearer ${token}` },
      payload: { ...LOG_RETENTION_DEFAULTS, hotRetentionDays: 0 },
    });
    expect(res.statusCode).toBe(400);
    const after = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/retention`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(after.json()).toMatchObject({ hotRetentionDays: 7, updatedAt: null });
  });

  it.each([{}, []])('treats the preview body %j as no override or rejects it', async body => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup/preview`,
      headers: { authorization: `Bearer ${token}` },
      payload: body,
    });
    expect(res.statusCode).toBe(Array.isArray(body) ? 400 : 200);
  });

  /** Holds the per-server lock, as a run in progress does. */
  function holdLock(): void {
    (app.logCleanup as unknown as { inFlight: Set<string> }).inFlight.add(SERVER_ID);
  }

  function writeArchive(fileName: string, bytes: Uint8Array): void {
    const archiveDir = path.join(app.dataPaths.logArchives, SERVER_ID);
    fs.mkdirSync(archiveDir, { recursive: true });
    fs.writeFileSync(path.join(archiveDir, fileName), bytes);
  }

  it.each(['logs/cleanup', 'logs/archives/logs-2026-12-09.zip/restore'])(
    'answers 409 while another cleanup or restore runs: POST %s',
    async route => {
      writeArchive('logs-2026-12-09.zip', zipSync({ 'a.ADM': new TextEncoder().encode('x') }));
      writeProfileFile('old.RPT', 'x', 20);
      holdLock();

      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/servers/${SERVER_ID}/${route}`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ errorCode: 'SERVER_LOG_CLEANUP_IN_PROGRESS' });
      expect(fs.readdirSync(profilesDir)).toEqual(['old.RPT']);
    },
  );

  it('rejects a damaged archive with 422 and leaves no file behind', async () => {
    writeArchive('logs-2026-12-09.zip', Buffer.from('not a zip at all, just some text'));
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-09.zip/restore`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ errorCode: 'SERVER_LOG_ARCHIVE_INVALID' });
    expect(fs.existsSync(profilesDir) ? fs.readdirSync(profilesDir) : []).toEqual([]);
  });

  it.each(['run', 'restore'] as const)('answers 500 when a %s fails unexpectedly', async method => {
    writeArchive('logs-2026-12-09.zip', zipSync({ 'a.ADM': new TextEncoder().encode('x') }));
    vi.spyOn(app.logCleanup, method).mockRejectedValue(new Error('boom'));
    const res = await app.inject({
      method: 'POST',
      url:
        method === 'run'
          ? `/api/v1/servers/${SERVER_ID}/logs/cleanup`
          : `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-09.zip/restore`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(500);
  });

  it('returns the summary of a run that completed with errors', async () => {
    const summary = {
      trigger: 'manual' as const,
      completedAt: '2026-12-17T00:00:00.000Z',
      archivedFiles: 0,
      archivesCreated: 0,
      deletedLogs: 0,
      deletedDumps: 0,
      deletedArchives: 0,
      reclaimedBytes: 0,
      skippedActiveFiles: 0,
      errors: ['locked file'],
    };
    vi.spyOn(app.logCleanup, 'run').mockResolvedValue(summary);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/cleanup`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(summary);
  });

  it('lists the file count per archive, null for a damaged one', async () => {
    const bytes = new TextEncoder().encode('x');
    writeArchive('logs-2026-12-11.zip', zipSync({ 'a.ADM': bytes, 'b.RPT': bytes }));
    writeArchive('logs-2026-12-10.zip', Buffer.from('broken'));
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(
      serverLogArchivesResponseSchema.parse(res.json()).archives.map(a => a.fileCount),
    ).toEqual([2, null]);
  });

  it('answers 404 for a missing archive and for a directory named like one', async () => {
    const download = (fileName: string) =>
      app.inject({
        method: 'GET',
        url: `/api/v1/servers/${SERVER_ID}/logs/archives/${fileName}/download`,
        headers: { authorization: `Bearer ${token}` },
      });
    // No archive directory yet.
    expect((await download('logs-2026-12-09.zip')).statusCode).toBe(404);
    fs.mkdirSync(path.join(app.dataPaths.logArchives, SERVER_ID, 'logs-2026-12-09.zip'), {
      recursive: true,
    });
    expect((await download('logs-2026-12-09.zip')).statusCode).toBe(404);
    expect((await download('logs-2026-12-08.zip')).statusCode).toBe(404);
  });

  it('answers 404 to a restore of a missing archive', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-01.zip/restore`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ errorCode: 'SERVER_LOG_ARCHIVE_NOT_FOUND' });
  });

  it.each([
    ['ENOENT', 404],
    ['EPERM', 500],
  ])('maps a delete failing with %s to %i', async (code, status) => {
    writeArchive('logs-2026-12-09.zip', Buffer.from('x'));
    vi.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    syncBuiltinESMExports();
    try {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-09.zip`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(status);
    } finally {
      vi.restoreAllMocks();
      syncBuiltinESMExports();
    }
  });

  it('refuses an archive path that resolves outside the archive directory', async () => {
    writeArchive('logs-2026-12-09.zip', Buffer.from('x'));
    contained.value = false;
    try {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-09.zip`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ errorCode: 'SERVER_LOG_ARCHIVE_INVALID' });
    } finally {
      contained.value = true;
    }
  });

  it('removes the archive directory when the server is deleted', async () => {
    writeArchive('logs-2026-12-09.zip', Buffer.from('x'));
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/servers/${SERVER_ID}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(fs.existsSync(path.join(app.dataPaths.logArchives, SERVER_ID))).toBe(false);
  });

  it('still deletes the server when its archive directory cannot be removed', async () => {
    vi.spyOn(fs.promises, 'rm').mockRejectedValueOnce(new Error('EBUSY'));
    syncBuiltinESMExports();
    try {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/servers/${SERVER_ID}`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(200);
      expect(db.db.select().from(servers).all()).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      syncBuiltinESMExports();
    }
  });

  it('restores logs from a historical archive back into profiles/ via POST /restore', async () => {
    const archiveDir = path.join(app.dataPaths.logArchives, SERVER_ID);
    fs.mkdirSync(archiveDir, { recursive: true });
    fs.writeFileSync(
      path.join(archiveDir, 'logs-2026-12-09.zip'),
      zipSync({ 'DayZServer_x64_2026-12-09.ADM': new TextEncoder().encode('hit event\n') }),
    );

    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/v1/servers/${SERVER_ID}/logs/archives/logs-2026-12-09.zip/restore`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(restoreRes.statusCode).toBe(200);
    const restored = restoreLogArchiveResponseSchema.parse(restoreRes.json());
    expect(restored.restoredFiles).toBe(1);
    expect(restored.skippedExisting).toBe(0);
    expect(fs.existsSync(path.join(profilesDir, 'DayZServer_x64_2026-12-09.ADM'))).toBe(true);
    expect(fs.existsSync(path.join(archiveDir, 'logs-2026-12-09.zip'))).toBe(true);
  });
});
