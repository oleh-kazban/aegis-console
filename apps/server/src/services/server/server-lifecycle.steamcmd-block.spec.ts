import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LAUNCH_OPTIONS } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, serverMods, servers } from '@aegis/database';

import { BackgroundTaskRegistry } from '../tasks/task-registry.service';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { LifecycleError, ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_ID = '22222222-2222-4222-a222-222222222222';

describe('ServerLifecycleService start while SteamCMD is running', () => {
  let installPath: string;
  let dbInstance: DatabaseInstance;
  let processes: FakeProcessManager;
  let registry: BackgroundTaskRegistry;
  let service: ServerLifecycleService;
  let finish: () => void;

  const addMod = (workshopId: string, order: number, enabled = true) => {
    const folder = `@Mod${order}`;
    fs.mkdirSync(path.join(installPath, folder));
    fs.writeFileSync(path.join(installPath, folder, 'meta.cpp'), `publishedid = ${workshopId};\n`);
    const now = new Date();
    dbInstance.db
      .insert(serverMods)
      .values({
        id: `mod-${order}`,
        serverId: SERVER_ID,
        workshopId,
        folderName: folder,
        name: `Mod${order}`,
        loadOrder: order,
        enabled,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  };

  const startTask = (serverId: string, workshopIds?: string[]) =>
    registry.startSteamCmdTask({
      kind: 'mod_download',
      serverId,
      workshopIds,
      label: 'task',
      run: () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    });

  beforeEach(() => {
    installPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-block-')));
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
    registry = new BackgroundTaskRegistry({ broadcast: vi.fn() });
    service = new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
        steamCmdBlocks: (id, ids) => registry.isServerBlockedBySteamCmd(id, ids),
      },
      { readinessProbe: async () => true },
    );
  });

  afterEach(async () => {
    await service.close();
    registry.close();
    dbInstance.close();
    fs.rmSync(installPath, { recursive: true, force: true });
  });

  async function expectBlocked(promise: Promise<unknown>) {
    const error = await promise.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LifecycleError);
    expect(error).toMatchObject({
      errorCode: 'SERVER_STEAMCMD_TASK_RUNNING',
      statusCode: 409,
      params: { name: 'Chernarus' },
    });
    expect(processes.spawnCalls).toHaveLength(0);
  }

  it('refuses start with 409 while a task targets this server', async () => {
    startTask(SERVER_ID);
    await expectBlocked(service.start(SERVER_ID));
  });

  it('refuses start while a sibling task writes an enabled mod of the server', async () => {
    addMod('1000000001', 1);
    startTask(OTHER_ID, ['1000000001', '1000000009']);
    await expectBlocked(service.start(SERVER_ID));
  });

  it('starts when the sibling task writes only mods the server does not use', async () => {
    addMod('1000000001', 1);
    startTask(OTHER_ID, ['1000000009']);
    await service.start(SERVER_ID);
    expect(processes.spawnCalls).toHaveLength(1);
  });

  it('starts when the sibling task writes only a disabled mod of the server', async () => {
    addMod('1000000001', 1, false);
    startTask(OTHER_ID, ['1000000001']);
    await service.start(SERVER_ID);
    expect(processes.spawnCalls).toHaveLength(1);
  });

  it('starts again once the task finished', async () => {
    startTask(SERVER_ID);
    await expectBlocked(service.start(SERVER_ID));
    finish();
    await vi.waitFor(() => expect(registry.isSteamCmdBusy()).toBe(false));
    await service.start(SERVER_ID);
    expect(processes.spawnCalls).toHaveLength(1);
  });

  it('starts as before when no steamCmdBlocks dependency is wired', async () => {
    const plain = new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes,
        locks: { assertNoActiveEditLock: vi.fn() },
      },
      { readinessProbe: async () => true },
    );
    startTask(SERVER_ID);
    await plain.start(SERVER_ID);
    expect(processes.spawnCalls).toHaveLength(1);
    await plain.close();
  });
});
