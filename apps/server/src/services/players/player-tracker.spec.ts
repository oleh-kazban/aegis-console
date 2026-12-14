import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server } from '@aegis/database';

import { failedWrite } from './__fixtures__/rpt';
import { PlayerTracker, type PlayerTrackerOptions } from './player-tracker';

const NOW = Date.parse('2026-12-12T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const running = { id: 'a', status: 'running' } as Server;
const stopped = { id: 'b', status: 'stopped' } as Server;
const second = { id: 'c', status: 'running' } as Server;

let scan: ReturnType<typeof vi.fn<(server: Server) => Promise<void>>>;
let poll: ReturnType<typeof vi.fn<(server: Server) => Promise<unknown>>>;
let prune: ReturnType<typeof vi.fn<(before: Date) => void>>;
let stopReader: ReturnType<typeof vi.fn<() => void>>;
let warn: ReturnType<typeof vi.fn<(details: object, message: string) => void>>;
let servers: Server[];
let tracker: PlayerTracker;

const create = (overrides: Partial<PlayerTrackerOptions> = {}) =>
  new PlayerTracker({
    listServers: () => servers,
    getServer: id => servers.find(server => server.id === id),
    poll,
    reader: { scan, stop: stopReader },
    roster: { prune },
    logger: { warn },
    ...overrides,
  });

/** Makes the next scan wait until the returned function is called. */
function holdNextScan(): () => void {
  let finish: () => void = () => undefined;
  scan.mockReturnValueOnce(new Promise<void>(resolve => (finish = resolve)));
  return () => finish();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  scan = vi.fn().mockResolvedValue(undefined);
  poll = vi.fn().mockResolvedValue(undefined);
  prune = vi.fn();
  stopReader = vi.fn();
  warn = vi.fn();
  servers = [running, stopped];
  tracker = create();
});

afterEach(async () => {
  await tracker.stop();
  vi.useRealTimers();
});

describe('PlayerTracker', () => {
  it('reads every log and applies the 90-day retention at once on start', async () => {
    tracker.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(scan.mock.calls).toEqual([[running], [stopped]]);
    expect(prune.mock.calls).toEqual([[new Date(NOW - 90 * DAY)]]);
  });

  it('reads the logs every 15 s', async () => {
    tracker.start();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(scan).toHaveBeenCalledTimes(6);
  });

  it('starts only one timer', async () => {
    tracker.start();
    tracker.start();
    await vi.advanceTimersByTimeAsync(15_000);

    expect(scan).toHaveBeenCalledTimes(4);
  });

  it('polls the running servers only, once a minute', async () => {
    tracker.start();

    await vi.advanceTimersByTimeAsync(59_999);
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(poll.mock.calls).toEqual([[running]]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it('does not poll a server that stopped since the list was taken', async () => {
    tracker = create({ getServer: id => ({ id, status: 'stopped' }) as Server });
    tracker.start();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(poll).not.toHaveBeenCalled();
  });

  it('applies retention again after a day', async () => {
    tracker.start();

    await vi.advanceTimersByTimeAsync(DAY - 15_000);
    expect(prune).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);

    expect(prune).toHaveBeenCalledTimes(2);
    expect(prune).toHaveBeenLastCalledWith(new Date(NOW + DAY - 90 * DAY));
  });

  it('never runs two rounds at once', async () => {
    const finish = holdNextScan();
    tracker.start();

    await vi.advanceTimersByTimeAsync(45_000);
    expect(scan).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it('waits for the running round on stop and does nothing afterwards', async () => {
    const finish = holdNextScan();
    tracker.start();
    let stoppedYet = false;

    const stopping = tracker.stop().then(() => (stoppedYet = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(stoppedYet).toBe(false);
    expect(stopReader).toHaveBeenCalled();

    finish();
    await stopping;
    await tracker.tick();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it('polls no further server once stopped', async () => {
    servers = [running, second];
    poll.mockImplementationOnce(async () => {
      void tracker.stop();
    });
    tracker.start();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(poll).toHaveBeenCalledTimes(1);
  });

  it('logs a failed round and carries on with the next one', async () => {
    prune.mockImplementationOnce(() => {
      throw new Error('locked');
    });
    tracker.start();
    await vi.advanceTimersByTimeAsync(15_000);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['poll', () => poll.mockRejectedValueOnce(failedWrite()), { serverId: 'a' }],
    [
      'round',
      () =>
        prune.mockImplementationOnce(() => {
          throw failedWrite();
        }),
      {},
    ],
  ])('logs only the error code of a failed %s', async (_label, fail, context) => {
    fail();
    tracker.start();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(warn.mock.calls).toEqual([[{ ...context, reason: 'SQLITE_BUSY' }, expect.any(String)]]);
    expect(warn.mock.calls[0]?.[1]).not.toMatch(/Survivor|192\.0\.2\.10/);
  });

  it('polls the other servers when one poll fails', async () => {
    servers = [running, second];
    poll.mockRejectedValueOnce(new Error('boom'));
    tracker.start();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(poll).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ serverId: 'a' }),
      expect.any(String),
    );
  });
});
