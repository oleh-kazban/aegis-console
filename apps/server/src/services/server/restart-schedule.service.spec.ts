import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DatabaseInstance,
  initDatabase,
  type Server,
  serverRestartSchedules,
  servers,
} from '@aegis/database';

import { RestartScheduleService } from './restart-schedule.service';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const OTHER_SERVER_ID = '44444444-4444-4444-a444-444444444444';

const at = (day: number, hour: number, minute = 0): number =>
  new Date(2026, 11, day, hour, minute).getTime();
const iso = (time: number) => new Date(time).toISOString();

describe('RestartScheduleService (DSM-00240)', () => {
  let dbInstance: DatabaseInstance;
  let now: number;
  let cancelPendingStop: ReturnType<typeof vi.fn>;
  let service: RestartScheduleService;

  const server = (id = SERVER_ID): Server =>
    dbInstance.db.select().from(servers).where(eq(servers.id, id)).get() as Server;

  function addServer(id: string, port: number) {
    const ts = new Date(at(1, 0));
    dbInstance.db
      .insert(servers)
      .values({
        id,
        name: id,
        installPath: `/opt/${port}`,
        profilePath: 'profiles',
        missionPath: 'mpmissions/x',
        gamePort: port,
        queryPort: port + 1,
        rconPort: port + 2,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
  }

  const add = (timeOfDay: string, enabled = true) =>
    service.create(server(), { timeOfDay, enabled });
  const handle = (id: string, time: number) =>
    dbInstance.db
      .update(serverRestartSchedules)
      .set({ lastHandledAt: new Date(time) })
      .where(eq(serverRestartSchedules.id, id))
      .run();
  const nextRunAt = () => service.list(server()).nextRunAt;

  beforeEach(() => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    addServer(SERVER_ID, 2302);
    now = at(13, 11);
    cancelPendingStop = vi.fn();
    service = new RestartScheduleService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      lifecycle: { cancelPendingStop },
      clock: () => now,
      resolveTimeZone: () => 'Europe/Kyiv',
    });
  });

  afterEach(() => dbInstance.close());

  it('lists the times in order with the host time zone and no next run while all are off', () => {
    add('18:00', false);
    add('06:00', false);

    const list = service.list(server());

    expect(list.schedules.map(s => s.timeOfDay)).toEqual(['06:00', '18:00']);
    expect(list.hostTimeZone).toBe('Europe/Kyiv');
    expect(list.nextRunAt).toBeNull();
  });

  it('uses the earliest upcoming enabled time, ignoring disabled ones', () => {
    add('11:30', false);
    add('18:00');
    add('12:00');

    expect(nextRunAt()).toBe(iso(at(13, 12)));
  });

  it('wraps to the next day over midnight', () => {
    add('00:00');
    now = at(13, 23, 30);

    expect(nextRunAt()).toBe(iso(at(14, 0)));
  });

  it('moves to tomorrow once the time is reached', () => {
    add('12:00');
    now = at(13, 12);

    expect(nextRunAt()).toBe(iso(at(14, 12)));
  });

  it('leaves out a cancelled or skipped run', () => {
    const noon = add('12:00');
    handle(noon.id, at(13, 12));

    expect(nextRunAt()).toBe(iso(at(14, 12)));
  });

  it('still counts a run whose countdown is pending', () => {
    const noon = add('12:00');
    handle(noon.id, at(13, 12));
    dbInstance.db.update(servers).set({ pendingStopScheduleId: noon.id }).run();

    expect(nextRunAt()).toBe(iso(at(13, 12)));
  });

  it('rejects a second identical time on one server but allows it on another', () => {
    add('12:00');
    addServer(OTHER_SERVER_ID, 2402);

    expect(() => add('12:00')).toThrow(
      expect.objectContaining({ errorCode: 'RESTART_SCHEDULE_TIME_CONFLICT' }),
    );
    expect(
      service.create(server(OTHER_SERVER_ID), { timeOfDay: '12:00', enabled: true }),
    ).toBeDefined();
  });

  it('keeps a handled run when a save changes nothing, and forgets it after a change', async () => {
    const noon = add('12:00');
    handle(noon.id, at(13, 12));

    const unchanged = await service.update(server(), noon, { enabled: true });
    expect(unchanged.lastHandledAt).toEqual(new Date(at(13, 12)));
    expect(unchanged.updatedAt).toEqual(noon.updatedAt);

    const changed = await service.update(server(), noon, { timeOfDay: '13:00' });
    expect(changed.lastHandledAt).toBeNull();
  });

  it('cancels only the countdown the changed schedule started', async () => {
    const noon = add('12:00');
    const evening = add('18:00');
    dbInstance.db.update(servers).set({ pendingStopScheduleId: noon.id }).run();

    await service.update(server(), evening, { enabled: false });
    await service.remove(evening);
    expect(cancelPendingStop).not.toHaveBeenCalled();

    await service.remove(noon);
    expect(cancelPendingStop).toHaveBeenCalledExactlyOnceWith(SERVER_ID);
  });

  it('answers not found when the time was deleted before the update was saved', async () => {
    const noon = add('12:00');
    await service.remove(noon);

    await expect(service.update(server(), noon, { enabled: false })).rejects.toMatchObject({
      errorCode: 'RESTART_SCHEDULE_NOT_FOUND',
    });
  });

  it('fails instead of returning nothing when the created row is gone', () => {
    dbInstance.sqlite.exec(`
      CREATE TRIGGER drop_new AFTER INSERT ON server_restart_schedules
      BEGIN DELETE FROM server_restart_schedules WHERE id = NEW.id; END;
    `);

    expect(() => add('12:00')).toThrow(
      expect.objectContaining({ errorCode: 'INTERNAL_SERVER_ERROR' }),
    );
  });

  it('reports the time zone of the Aegis host by default', () => {
    const defaults = new RestartScheduleService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      lifecycle: { cancelPendingStop },
    });

    expect(defaults.list(server()).hostTimeZone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });

  it('starts a new time with the backup off and saves the switch per time', async () => {
    const noon = add('12:00');
    add('18:00');
    expect(service.list(server()).schedules.map(s => s.backup)).toEqual([false, false]);

    await service.update(server(), noon, { backup: true });

    expect(service.list(server()).schedules.map(s => s.backup)).toEqual([true, false]);
  });

  it('keeps the countdown and a handled run when only the backup switch changes', async () => {
    const noon = add('12:00');
    handle(noon.id, at(13, 12));
    dbInstance.db.update(servers).set({ pendingStopScheduleId: noon.id }).run();
    const before = service.findInServer(SERVER_ID, noon.id);
    now = at(13, 11, 30);

    const after = await service.update(server(), noon, { backup: true });

    expect(cancelPendingStop).not.toHaveBeenCalled();
    expect(after).toMatchObject({
      updatedAt: before?.updatedAt,
      lastHandledAt: new Date(at(13, 12)),
    });
  });

  it('keeps the backup switch when the time or its enabled state changes', async () => {
    const noon = add('12:00');
    const on = await service.update(server(), noon, { backup: true });

    const changed = await service.update(server(), on, { enabled: false, timeOfDay: '13:00' });

    expect(changed.backupBefore).toBe(true);
  });
});
