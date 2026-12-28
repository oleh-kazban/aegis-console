import { zipSync } from 'fflate';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { signSession } from '../__fixtures__/session-token';
import { insertUser } from '../__fixtures__/users';
import {
  createHarness,
  disposeHarnesses,
  type Harness,
  STOPPED_ID,
} from '../routes/__fixtures__/players-harness';
import { battlEyeConfigService } from '../services/server/battleye-config.service';
import { ServiceError } from '../services/service-error';

afterEach(async () => {
  vi.restoreAllMocks();
  await disposeHarnesses();
});

type Method = 'POST' | 'DELETE';
const call = (h: Harness, method: Method, url: string, payload?: object) =>
  h.app.inject({
    method,
    url: `/api/v1/${url}`,
    payload,
    headers: { authorization: `Bearer ${h.adminToken}` },
  });
const server = (route: string) => `servers/${STOPPED_ID}/${route}`;

const rows = (h: Harness) =>
  (
    h.db.sqlite
      .prepare('SELECT action, server_name, target, details FROM audit_log ORDER BY id')
      .all() as Record<string, string | null>[]
  ).map(row => ({ ...row, details: row.details ? JSON.parse(row.details) : null }));
const row = (action: string, target: string | null = null, details: object | null = null) => ({
  action,
  server_name: 'Stopped',
  target,
  details,
});
const appliance = (action: string, target: string | null = null) => ({
  ...row(action, target),
  server_name: null,
});

async function addMod(h: Harness): Promise<string> {
  const res = await call(h, 'POST', server('mods'), {
    sourceType: 'local',
    name: 'My Mod',
    folderName: '@MyMod',
  });
  expect(res.statusCode, res.body).toBe(201);
  h.db.sqlite.exec('DELETE FROM audit_log');
  return res.json().id;
}

const refusal = new ServiceError(409, 'SERVER_RUNNING_CONFIG_LOCKED', 'Refused');
const items = [{ name: 'COT' }, { name: 'CF' }];
const task = { id: 'task-1', progress: { items } };
const bulk = { count: 2 };

interface Case {
  name: string;
  /** Replaces the service behind the route with one that accepts or refuses. */
  fake: (h: Harness, fail: boolean) => void;
  send: (h: Harness, modId: string) => ReturnType<typeof call>;
  expected: ReturnType<typeof row>;
}

/** A stub for one service method. */
function stub<T extends object>(target: T, method: keyof T, value: unknown, fail: boolean) {
  const spy = vi.spyOn(target, method as never) as unknown as {
    mockImplementation: (run: () => Promise<unknown>) => void;
    mockImplementationOnce: (run: () => unknown) => void;
  };
  spy.mockImplementation(async () => {
    if (fail) throw refusal;
    return value;
  });
  return spy;
}
/** The same for a method the route calls without awaiting it. */
function stubSync<T extends object>(target: T, method: keyof T, value: unknown, fail: boolean) {
  const spy = vi.spyOn(target, method as never) as unknown as {
    mockImplementation: (run: () => unknown) => void;
  };
  spy.mockImplementation(() => {
    if (fail) throw refusal;
    return value;
  });
}

const detail = (h: Harness) => h.app.serverService.get(STOPPED_ID);

const CASES: Case[] = [
  {
    name: 'server start',
    fake: (h, fail) => stub(h.app.lifecycle, 'start', detail(h), fail),
    send: h => call(h, 'POST', server('start')),
    expected: row('serverStart'),
  },
  {
    name: 'server restart with a delay',
    fake: (h, fail) => stub(h.app.lifecycle, 'restart', detail(h), fail),
    send: h => call(h, 'POST', server('restart'), { delaySec: 120 }),
    expected: row('serverRestart', null, { delaySec: 120 }),
  },
  {
    name: 'game update',
    fake: (h, fail) => stub(h.app.serverUpdate, 'startUpdate', task, fail),
    send: h => call(h, 'POST', server('update'), {}),
    expected: row('serverUpdate'),
  },
  {
    name: 'config revision restore',
    fake: (h, fail) => stubSync(h.app.serverDzConfig, 'restore', {}, fail),
    send: h =>
      call(h, 'POST', server(`config/server-dz/revisions/${randomUUID()}/restore`), {
        sessionToken: randomUUID(),
        baseHash: 'a'.repeat(64),
      }),
    expected: row('configRestore', 'serverDZ.cfg'),
  },
  {
    name: 'BattlEye sync',
    fake: (_h, fail) => stubSync(battlEyeConfigService, 'syncBattlEyeConfig', {}, fail),
    send: h => call(h, 'POST', server('config/battleye/sync')),
    expected: row('battleyeSync'),
  },
  {
    name: 'mod import',
    fake: (h, fail) =>
      stub(h.app.modService, 'importPreset', { added: items, removedCount: 0 }, fail),
    send: h => call(h, 'POST', server('mods/import'), { preset: {} }),
    expected: row('modImport', 'COT, CF', bulk),
  },
  {
    name: 'replace-mode import that also removes mods',
    fake: (h, fail) =>
      stub(h.app.modService, 'importPreset', { added: items, removedCount: 3 }, fail),
    send: h => call(h, 'POST', server('mods/import'), { preset: {}, mode: 'replace' }),
    expected: row('modImport', 'COT, CF', { count: 2, removedCount: 3 }),
  },
  {
    name: 'import that only removes mods',
    fake: (h, fail) => stub(h.app.modService, 'importPreset', { added: [], removedCount: 2 }, fail),
    send: h => call(h, 'POST', server('mods/import'), { preset: {}, mode: 'replace' }),
    expected: row('modImport', null, { count: 0, removedCount: 2 }),
  },
  {
    name: 'mod download',
    fake: (h, fail) => stub(h.app.modSync, 'downloadMod', task, fail),
    send: (h, modId) => call(h, 'POST', server(`mods/${modId}/download`)),
    expected: row('modDownload', 'My Mod'),
  },
  {
    name: 'batch mod download',
    fake: (h, fail) => stub(h.app.modSync, 'downloadBatch', task, fail),
    send: h => call(h, 'POST', server('mods/download-batch'), {}),
    expected: row('modDownload', 'COT, CF', bulk),
  },
  {
    name: 'mod verification',
    fake: (h, fail) => stub(h.app.modSync, 'verifyMods', task, fail),
    send: h => call(h, 'POST', server('mods/verify'), {}),
    expected: row('modVerify', 'COT, CF', bulk),
  },
  {
    name: 'replacing real folders, naming only those replaced or awaiting a download',
    fake: (h, fail) =>
      stub(
        h.app.modReplace,
        'replace',
        {
          results: [
            { name: 'COT', outcome: 'replaced' },
            { name: 'Skipped', outcome: 'skipped' },
            { name: 'CF', outcome: 'awaiting_download' },
            { name: 'Broken', outcome: 'failed' },
          ],
        },
        fail,
      ),
    send: h => call(h, 'POST', server('mods/replace-real-folders'), { modIds: [randomUUID()] }),
    expected: row('modReplaceFolders', 'COT, CF', bulk),
  },
  {
    name: 'backup create',
    fake: (h, fail) => stub(h.app.serverBackups, 'create', task, fail),
    send: h => call(h, 'POST', server('backups')),
    expected: row('backupCreate'),
  },
  {
    name: 'backup restore',
    fake: (h, fail) => stub(h.app.serverBackups, 'restore', task, fail),
    send: h =>
      call(h, 'POST', server('backups/backup-20260101-000000-000Z.zip/restore'), {
        confirm: 'CONFIRM_RESTORE',
      }),
    expected: row('backupRestore', 'backup-20260101-000000-000Z.zip'),
  },
  {
    name: 'server wipe',
    fake: (h, fail) => stub(h.app.serverBackups, 'wipe', task, fail),
    send: h => call(h, 'POST', server('wipe'), { confirm: 'CONFIRM_WIPE' }),
    expected: row('serverWipe'),
  },
  {
    name: 'Steam session clear',
    fake: (h, fail) => stub(h.app.steamSettingsService, 'clearSession', {}, fail),
    send: h => call(h, 'POST', 'settings/steam/session/clear'),
    expected: appliance('steamSessionClear'),
  },
  {
    name: 'Steam sign-in',
    fake: (h, fail) => stub(h.app.steamSettingsService, 'startLogin', {}, fail),
    send: h => call(h, 'POST', 'settings/steam/session/login'),
    expected: appliance('steamSignIn'),
  },
  {
    name: 'Steam challenge answer',
    fake: (h, fail) => stub(h.app.steamSettingsService, 'respondToChallenge', {}, fail),
    send: h =>
      call(h, 'POST', 'settings/steam/challenge/respond', {
        challengeId: randomUUID(),
        code: 'Q7X9Z',
      }),
    expected: appliance('steamChallengeAnswer'),
  },
  {
    name: 'Steam challenge abort',
    fake: (h, fail) => stub(h.app.steamSettingsService, 'abortChallenge', {}, fail),
    send: h => call(h, 'POST', 'settings/steam/challenge/abort', { challengeId: randomUUID() }),
    expected: appliance('steamChallengeAbort'),
  },
  {
    name: 'SteamCMD installation',
    fake: (h, fail) => stub(h.app.steamSettingsService, 'installSteamCmd', {}, fail),
    send: h => call(h, 'POST', 'settings/steam/install'),
    expected: appliance('steamcmdInstall'),
  },
];

describe.each(CASES)('$name (AC-1, AC-2)', ({ fake, send, expected }) => {
  const run = async (fail: boolean) => {
    const h = await createHarness();
    const modId = await addMod(h);
    fake(h, fail);
    return { h, res: await send(h, modId) };
  };

  it('writes one record when accepted', async () => {
    const { h, res } = await run(false);

    expect(res.statusCode, res.body).toBeLessThan(300);
    expect(rows(h)).toEqual([expected]);
  });

  it('writes nothing when refused', async () => {
    const { h, res } = await run(true);

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(rows(h)).toEqual([]);
  });
});

describe('replacing real folders records what changed on disk', () => {
  const failed = (name: string, errorCode: string, backupName?: string) => ({
    name,
    outcome: 'failed',
    errorCode,
    ...(backupName ? { backupName } : {}),
  });
  const unchanged = [
    failed('Restored', 'LINK_FAILED', '@Restored_backup'),
    failed('Untouched', 'RENAME_FAILED'),
    { name: 'Skipped', outcome: 'skipped' },
  ];
  const replace = async (results: object[], backups: string[]) => {
    const h = await createHarness();
    for (const name of backups) fs.mkdirSync(path.join(h.installDir, name));
    stub(h.app.modReplace, 'replace', { results }, false);
    const res = await call(h, 'POST', server('mods/replace-real-folders'), {
      modIds: [randomUUID()],
    });
    expect(res.statusCode, res.body).toBe(200);
    return h;
  };

  it('includes a failed item whose backup folder is still there', async () => {
    const h = await replace(
      [
        failed('Keys', 'KEYS_FAILED', '@Keys_backup'),
        failed('Link', 'LINK_FAILED', '@Link_backup'),
        ...unchanged,
      ],
      ['@Keys_backup', '@Link_backup'],
    );

    expect(rows(h)).toEqual([row('modReplaceFolders', 'Keys, Link', { count: 2 })]);
  });

  it('writes no record when nothing changed, although the request is accepted', async () => {
    const h = await replace(unchanged, []);

    expect(rows(h)).toEqual([]);
  });
});

describe('log cleanup and archives (AC-1, AC-2)', () => {
  const ARCHIVE = 'logs-2026-12-10.zip';
  const archive = (h: Harness) => {
    const dir = path.join(h.app.dataPaths.logArchives, STOPPED_ID);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ARCHIVE), zipSync({ 'a.RPT': new Uint8Array([1]) }));
  };

  it('records a manual cleanup, an archive restore and an archive delete by file name', async () => {
    const h = await createHarness();
    fs.mkdirSync(h.profileDir, { recursive: true });
    archive(h);

    const cleanup = await call(h, 'POST', server('logs/cleanup'));
    const restore = await call(h, 'POST', server(`logs/archives/${ARCHIVE}/restore`));
    const remove = await call(h, 'DELETE', server(`logs/archives/${ARCHIVE}`));

    for (const res of [cleanup, restore, remove]) expect(res.statusCode, res.body).toBe(200);
    expect(rows(h)).toEqual([
      row('logCleanup'),
      row('logArchiveRestore', ARCHIVE),
      row('logArchiveDelete', ARCHIVE),
    ]);
  });

  it('records nothing for a missing archive or a cleanup that is refused', async () => {
    const h = await createHarness();
    vi.spyOn(h.app.logCleanup, 'run').mockRejectedValue(refusal);

    for (const res of [
      await call(h, 'POST', server('logs/cleanup')),
      await call(h, 'POST', server(`logs/archives/${ARCHIVE}/restore`)),
      await call(h, 'DELETE', server(`logs/archives/${ARCHIVE}`)),
    ]) {
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
    }
    expect(rows(h)).toEqual([]);
  });
});

describe('a backup delete that fails partway', () => {
  const [FIRST, STUCK, LAST] = ['01', '02', '03'].map(day => `backup-202601${day}-000000-000Z.zip`);
  const backupDir = (h: Harness) => path.join(h.dataDir, 'backups', 'servers', STOPPED_ID);
  const remove = (h: Harness, ids: string[]) => call(h, 'POST', server('backups/delete'), { ids });
  /** A folder under a backup name cannot be unlinked. */
  const stuck = (h: Harness) => fs.mkdirSync(path.join(backupDir(h), STUCK), { recursive: true });

  it('records the backups that were deleted, although the request fails', async () => {
    const h = await createHarness();
    stuck(h);
    for (const id of [FIRST, LAST]) fs.writeFileSync(path.join(backupDir(h), id), 'x');

    const res = await remove(h, [FIRST, STUCK, LAST]);

    expect(res.statusCode, res.body).toBe(500);
    expect(rows(h)).toEqual([row('backupDelete', `${FIRST}, ${LAST}`, { count: 2 })]);
  });

  it('records nothing when no backup was deleted', async () => {
    const h = await createHarness();
    stuck(h);

    const res = await remove(h, [STUCK]);

    expect(res.statusCode, res.body).toBe(500);
    expect(rows(h)).toEqual([]);
  });

  it.each([
    [[FIRST], [row('backupDelete', FIRST, { count: 1 })]],
    [[], []],
  ])('on a 409 after deleting %j records just those', async (gone, expected) => {
    const h = await createHarness();
    vi.spyOn(h.app.serverBackups, 'remove').mockImplementation(async (_server, _ids, onDeleted) => {
      for (const id of gone) onDeleted?.(id);
      throw new ServiceError(409, 'SERVER_BACKUP_IN_USE', 'In use');
    });

    const res = await remove(h, [FIRST, LAST]);

    expect(res.statusCode).toBe(409);
    expect(rows(h)).toEqual(expected);
  });
});

describe('operator session delete (AC-1, AC-2)', () => {
  it('records the operator by username, and nothing for an unknown session', async () => {
    const h = await createHarness();
    const root = signSession(h.app, { role: 'root', username: 'owner' }).accessToken;
    const asRoot = { ...h, adminToken: root };
    const user = insertUser(h.db, { username: 'helper' });
    const { sid } = signSession(h.app, { sub: user.id, username: 'helper' });
    const url = (session: string) => `operators/${user.id}/sessions/${session}`;

    expect((await call(asRoot, 'DELETE', url(randomUUID()))).statusCode).toBe(404);
    expect(rows(h)).toEqual([]);

    expect((await call(asRoot, 'DELETE', url(sid))).statusCode).toBe(204);
    expect(rows(h)).toEqual([appliance('operatorSessionDelete', 'helper')]);
  });
});
