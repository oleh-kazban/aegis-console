import { asc, eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LAUNCH_OPTIONS, type ModLoadTarget } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, serverMods, servers } from '@aegis/database';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { buildLaunchCommandPreview } from './launch-command.service';
import { ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';

describe('ServerLifecycleService mod folder names', () => {
  let installPath: string;
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let service: ServerLifecycleService;

  const addFolder = (folder: string, workshopId: string) => {
    fs.mkdirSync(path.join(installPath, folder));
    fs.writeFileSync(path.join(installPath, folder, 'meta.cpp'), `publishedid = ${workshopId};\n`);
  };

  const addMod = (
    folderName: string,
    workshopId: string,
    loadOrder: number,
    loadTarget: ModLoadTarget = 'client_server',
  ) => {
    const now = new Date();
    dbInstance.db
      .insert(serverMods)
      .values({
        id: `mod-${loadOrder}`,
        serverId: SERVER_ID,
        workshopId,
        folderName,
        name: folderName.slice(1),
        loadTarget,
        loadOrder,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  };

  beforeEach(() => {
    installPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-mod-folders-')));
    dbInstance = initDatabase({ dbPath: ':memory:' });
    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'Chernarus',
        installPath,
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        gamePort: 2302,
        launchOptions: DEFAULT_LAUNCH_OPTIONS,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    processes = new FakeProcessManager();
    service = new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
      },
      { readinessProbe: async () => true },
    );
  });

  afterEach(async () => {
    await service.close();
    dbInstance.close();
    fs.rmSync(installPath, { recursive: true, force: true });
  });

  it('passes the folder name found on disk in -mod= and -serverMod= when the stored name has spaces', async () => {
    addFolder('@CoreLib', '1000000001');
    addFolder('@Alpha-Framework', '1000000002');
    addFolder('@Beta-Tools', '1000000003');
    addMod('@CoreLib', '1000000001', 1);
    addMod('@Alpha Framework', '1000000002', 2);
    addMod('@Beta Tools', '1000000003', 3, 'server_only');

    await service.start(SERVER_ID);

    const args = processes.spawnCalls[0]?.args ?? [];
    expect(args.filter(arg => /^-(serverMod|mod)=/.test(arg))).toEqual([
      '-mod=@CoreLib;@Alpha-Framework',
      '-serverMod=@Beta-Tools',
    ]);
  });

  const savedFolders = () =>
    dbInstance.db
      .select()
      .from(serverMods)
      .orderBy(asc(serverMods.loadOrder))
      .all()
      .map(mod => mod.folderName);

  const preview = () => {
    const server = dbInstance.db.select().from(servers).all()[0];
    const mods = dbInstance.db.select().from(serverMods).all();
    if (!server) throw new Error('server row missing');
    return buildLaunchCommandPreview(server, mods);
  };

  it('saves the corrected folders to the mod rows on start', async () => {
    addFolder('@Alpha-Framework', '1000000002');
    addFolder('@Beta-Tools', '1000000003');
    addMod('@Alpha Framework', '1000000002', 1);
    addMod('@Beta Tools', '1000000003', 2, 'server_only');

    await service.start(SERVER_ID);

    expect(savedFolders()).toEqual(['@Alpha-Framework', '@Beta-Tools']);
  });

  it('saves two mods that had each other folder names', async () => {
    addFolder('@Alpha', '1000000001');
    addFolder('@Beta', '1000000002');
    addMod('@Beta', '1000000001', 1);
    addMod('@Alpha', '1000000002', 2);

    await service.start(SERVER_ID);

    expect(savedFolders()).toEqual(['@Alpha', '@Beta']);
  });

  it('starts with the found folder when a disabled mod still holds that name', async () => {
    addFolder('@Alpha-Framework', '1000000002');
    addMod('@Alpha Framework', '1000000002', 1);
    addMod('@Alpha-Framework', '1000000009', 2);
    dbInstance.db
      .update(serverMods)
      .set({ enabled: false })
      .where(eq(serverMods.id, 'mod-2'))
      .run();

    await service.start(SERVER_ID);

    expect(processes.spawnCalls[0]?.args).toContain('-mod=@Alpha-Framework');
    expect(savedFolders()).toEqual(['@Alpha Framework', '@Alpha-Framework']);
  });

  it('refuses to start without an enabled mod, counts the problem, and saves nothing', async () => {
    addFolder('@Alpha-Framework', '1000000002');
    addMod('@Alpha Framework', '1000000002', 1);
    addMod('@Lost Mod', '1000000004', 2);

    await expect(service.start(SERVER_ID)).rejects.toMatchObject({
      errorCode: 'SERVER_LAUNCH_NOT_READY',
      message: expect.stringContaining('1 problem.'),
    });

    expect(processes.spawnCalls).toHaveLength(0);
    expect(savedFolders()).toEqual(['@Alpha Framework', '@Lost Mod']);
  });

  it('shows the found folders in the launch preview and saves nothing', () => {
    addFolder('@Alpha-Framework', '1000000002');
    addMod('@Alpha Framework', '1000000002', 1);

    const result = preview();

    expect(result.mods.modFolders).toEqual(['@Alpha-Framework']);
    expect(result.command.args).toContain('-mod=@Alpha-Framework');
    expect(savedFolders()).toEqual(['@Alpha Framework']);
  });

  it('shows the folder problem in the launch preview and offers no command', () => {
    addMod('@Lost Mod', '1000000004', 1);

    const { command } = preview();

    expect(command).toMatchObject({ ready: false, args: [], commandLine: '', segments: [] });
    expect(command.issues).toEqual([
      expect.objectContaining({
        code: 'LAUNCH_MOD_FOLDER_NOT_FOUND',
        severity: 'error',
        message: expect.not.stringContaining('Lost Mod'),
        details: [expect.stringContaining('"Lost Mod"')],
      }),
    ]);
  });

  it('shows other launch errors next to the folder problem and drops warnings', () => {
    addMod('@Lost Mod', '1000000004', 1);
    dbInstance.db
      .update(servers)
      .set({
        profilePath: '../outside',
        launchOptions: { ...DEFAULT_LAUNCH_OPTIONS, filePatching: true },
      })
      .run();

    const { issues } = preview().command;

    expect(issues.every(issue => issue.severity === 'error')).toBe(true);
    expect(issues.map(issue => issue.code)).toEqual([
      expect.not.stringMatching('LAUNCH_MOD_FOLDER_NOT_FOUND'),
      'LAUNCH_MOD_FOLDER_NOT_FOUND',
    ]);
  });
});
