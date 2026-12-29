import { appendFile, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { FakeProcessManager } from './__fixtures__/fake-process-manager';
import { FakeRconSessions } from './__fixtures__/fake-rcon-session';
import { ServerLifecycleService } from './server-lifecycle.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const MISSION = 'mpmissions/dayzOffline.chernarusplus';

describe('ServerLifecycleService readiness (DSM-00365)', () => {
  let dir: string;
  let rptPath: string;
  let dbInstance: DatabaseInstance;
  let service: ServerLifecycleService;

  const status = () => dbInstance.db.select().from(servers).all()[0]?.status;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-ready-'));
    await mkdir(path.join(dir, MISSION), { recursive: true });
    await mkdir(path.join(dir, 'profiles'));
    await writeFile(
      path.join(dir, MISSION, 'init.c'),
      'void main()\n{\n\tHive ce = CreateHive();\n\tif (ce)\n\t\tce.InitOffline();\n}\n',
    );
    rptPath = path.join(dir, 'profiles', 'DayZServer_x64_2026-12-24_00-00-09.RPT');
    await writeFile(
      rptPath,
      '== DayZServer_x64.exe -config=serverDZ.cfg -port=2302 -profiles=profiles\n' +
        ' 0:00:09.834 ENGINE    (W): Process affinity forced to f\n',
    );

    dbInstance = initDatabase({ dbPath: ':memory:' });
    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        id: SERVER_ID,
        name: 'Chernarus',
        installPath: dir,
        profilePath: 'profiles',
        missionPath: MISSION,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterEach(async () => {
    await service.close();
    dbInstance.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('stays starting after the query answer until the RPT reports the init sequence finished', async () => {
    const probe = vi.fn(async () => true);
    service = new ServerLifecycleService(
      {
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        processes: new FakeProcessManager(),
        locks: { assertNoActiveEditLock: () => undefined },
        rcon: new FakeRconSessions().factory,
      },
      // Host platform (the default): the temp install path must be valid for it.
      { readyPollMs: 10, readinessProbe: probe },
    );

    await service.start(SERVER_ID);
    await vi.waitFor(() => expect(probe).toHaveBeenCalled());
    // "Nothing happens" has no event to wait for: give several more readiness checks time to run.
    await new Promise(resolve => setTimeout(resolve, 300));

    expect(status()).toBe('starting');

    await appendFile(rptPath, ' 0:02:23.333 [CE][Hive] :: Init sequence finished.\n');

    await vi.waitFor(() => expect(status()).toBe('running'), { timeout: 3_000 });
  });

  describe('re-adopted starting server', () => {
    const readopt = async () => {
      const processes = new FakeProcessManager();
      processes.alive.set(4242, 'token-4242');
      dbInstance.db
        .update(servers)
        .set({
          status: 'starting',
          processPid: 4242,
          processStartToken: 'token-4242',
          processStartedAt: new Date(Date.now() - 60_000),
        })
        .run();
      const probe = vi.fn(async () => true);
      service = new ServerLifecycleService(
        {
          db: dbInstance.db,
          sqlite: dbInstance.sqlite,
          processes,
          locks: { assertNoActiveEditLock: () => undefined },
          rcon: new FakeRconSessions().factory,
        },
        { readyPollMs: 10, readinessProbe: probe },
      );
      await service.reconcile();
      await vi.waitFor(() => expect(probe).toHaveBeenCalled());
    };
    const settle = () => new Promise(resolve => setTimeout(resolve, 300));
    const FINISHED = ' 0:02:23.333 [CE][Hive] :: Init sequence finished.\n';

    it('stays starting until its RPT reports the init sequence finished', async () => {
      await readopt();
      await settle();
      expect(status()).toBe('starting');

      await appendFile(rptPath, FINISHED);

      await vi.waitFor(() => expect(status()).toBe('running'), { timeout: 3_000 });
    });

    it('runs when the line was written while Aegis was down', async () => {
      await appendFile(rptPath, FINISHED);

      await readopt();

      await vi.waitFor(() => expect(status()).toBe('running'), { timeout: 3_000 });
    });

    it('ignores the line in an RPT last written before the run started', async () => {
      await appendFile(rptPath, FINISHED);
      const old = new Date(Date.now() - 3_600_000);
      await utimes(rptPath, old, old);

      await readopt();
      await settle();

      expect(status()).toBe('starting');
    });

    it('runs on the query answer alone when the mission init.c is missing', async () => {
      await rm(path.join(dir, MISSION, 'init.c'));

      await readopt();

      await vi.waitFor(() => expect(status()).toBe('running'), { timeout: 3_000 });
    });
  });
});
