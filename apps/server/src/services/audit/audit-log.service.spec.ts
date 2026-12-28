import { performance } from 'node:perf_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DatabaseInstance, initDatabase, servers } from '@aegis/database';

import { insertUser } from '../../__fixtures__/users';

import { AuditLog, type AuditRecord, type FailedSignIn } from './audit-log.service';

const T0 = 1_700_000_000_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SERVER_A = '11111111-1111-4111-a111-111111111111';
const SERVER_B = '22222222-2222-4222-a222-222222222222';

describe('AuditLog', () => {
  let dbi: DatabaseInstance;
  let now: number;
  let error: ReturnType<typeof vi.fn>;
  let log: AuditLog;

  beforeEach(() => {
    dbi = initDatabase({ dbPath: ':memory:' });
    now = T0;
    error = vi.fn();
    log = new AuditLog({ db: dbi.db, sqlite: dbi.sqlite, logger: { error }, now: () => now });
  });

  afterEach(() => dbi.close());

  const add = (patch: Partial<AuditRecord> = {}) =>
    log.record({ action: 'serverStart', actorType: 'user', actor: 'alice', ...patch });
  const fail = (patch: Partial<FailedSignIn> = {}) =>
    log.recordFailedSignIn({
      username: 'alice',
      clientAddress: '203.0.113.1',
      reason: 'wrong_password',
      ...patch,
    });
  const count = (where = '1=1') =>
    (
      dbi.sqlite.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE ${where}`).get() as {
        n: number;
      }
    ).n;
  const entries = () => log.list({}).entries;

  describe('record', () => {
    it('holds the time, actor, action, server, target and details', () => {
      add({
        serverId: SERVER_A,
        serverName: 'Chernarus',
        target: 'Player One',
        details: { reason: 'AFK' },
      });

      expect(entries()).toEqual([
        {
          id: expect.any(Number),
          at: new Date(T0).toISOString(),
          firstAt: new Date(T0).toISOString(),
          action: 'serverStart',
          actorType: 'user',
          actor: 'alice',
          serverId: SERVER_A,
          serverName: 'Chernarus',
          target: 'Player One',
          clientAddress: null,
          attempts: 1,
          details: { reason: 'AFK' },
        },
      ]);
    });

    it('leaves the server empty for an appliance-wide action', () => {
      add({ action: 'profileEdit' });

      expect(entries()[0]).toMatchObject({ serverId: null, serverName: null, details: null });
    });

    it('keeps a value of exactly 500 characters and cuts a longer one to 500 with a mark (NFR-3)', () => {
      add({
        target: 'a'.repeat(500),
        serverName: 'b'.repeat(501),
        details: { reason: 'c'.repeat(900) },
      });

      const [entry] = entries();
      expect(entry.target).toBe('a'.repeat(500));
      expect(entry.serverName).toBe(`${'b'.repeat(499)}…`);
      expect(entry.details?.reason).toBe(`${'c'.repeat(499)}…`);
    });

    it('does not throw and logs an error naming the action when the write fails (AC-16)', () => {
      dbi.sqlite.exec('DROP TABLE audit_log');

      expect(() => add({ action: 'serverWipe' })).not.toThrow();
      expect(() => fail()).not.toThrow();

      expect(error.mock.calls.map(call => call[0].action)).toEqual(['serverWipe', 'signInFailed']);
    });

    it('keeps the record and its names after the account is deleted (AC-4)', () => {
      const user = insertUser(dbi, { username: 'alice' });
      add({ serverId: SERVER_A, serverName: 'Chernarus' });

      dbi.sqlite.prepare('DELETE FROM users WHERE id = ?').run(user.id);

      expect(entries()[0]).toMatchObject({ actor: 'alice', serverName: 'Chernarus' });
      expect(log.filters().operators).toEqual(['alice']);
    });
  });

  it.each(['not json', '{"count":-1}'])('reads unreadable details %j as none', details => {
    add();
    dbi.sqlite.prepare('UPDATE audit_log SET details = ?').run(details);

    expect(entries()[0]).toMatchObject({ action: 'serverStart', details: null });
  });

  it('caps a long client address at 500 characters in both write paths (NFR-3)', () => {
    const address = 'f'.repeat(600);
    const stored = `${'f'.repeat(499)}…`;

    add({ action: 'signIn', clientAddress: address });
    now = T0 + 1;
    fail({ clientAddress: address });
    fail({ clientAddress: address });

    expect(entries().map(e => [e.action, e.clientAddress, e.attempts])).toEqual([
      ['signInFailed', stored, 2],
      ['signIn', stored, 1],
    ]);
  });

  describe('failed sign-ins (AC-6 to AC-8)', () => {
    it('names the account as target, with no actor, the address and the reason', () => {
      fail({ reason: 'disabled' });

      expect(entries()[0]).toMatchObject({
        action: 'signInFailed',
        actorType: 'none',
        actor: null,
        target: 'alice',
        clientAddress: '203.0.113.1',
        attempts: 1,
        details: { reason: 'disabled' },
      });
    });

    it('collapses attempts within 15 minutes of the first into one record', () => {
      fail();
      now = T0 + 10 * MINUTE;
      fail();
      now = T0 + 15 * MINUTE - 1;
      fail({ reason: 'too_many_attempts' });

      expect(entries()).toHaveLength(1);
      expect(entries()[0]).toMatchObject({
        attempts: 3,
        firstAt: new Date(T0).toISOString(),
        at: new Date(T0 + 15 * MINUTE - 1).toISOString(),
        details: { reason: 'too_many_attempts' },
      });
    });

    it('starts a new record 15 minutes after the first, however recent the last attempt', () => {
      fail();
      now = T0 + 14 * MINUTE;
      fail();
      now = T0 + 15 * MINUTE;
      fail();

      expect(entries().map(e => e.attempts)).toEqual([1, 2]);
    });

    it('collapses unknown-account attempts together, apart from named accounts', () => {
      fail({ username: null, reason: 'unknown_user' });
      fail({ username: null, reason: 'unknown_user' });
      fail();

      expect(
        entries()
          .map(e => [e.target, e.attempts])
          .sort(),
      ).toEqual([
        [null, 2],
        ['alice', 1],
      ]);
    });

    it('keeps another address and another account apart', () => {
      fail();
      fail({ clientAddress: '203.0.113.2' });
      fail({ username: 'bob' });

      expect(entries()).toHaveLength(3);
    });
  });

  describe('cap of 1,000 failed sign-ins (AC-9)', () => {
    const seed = () => {
      for (let i = 0; i < 1000; i++) {
        now = T0 + i;
        fail({ clientAddress: `addr-${i}` });
      }
    };

    it('removes the oldest failed sign-in and nothing else when one more is added', () => {
      now = T0 - DAY;
      add({ target: 'older than every failed sign-in' });
      seed();
      expect(count("action = 'signInFailed'")).toBe(1000);

      now = T0 + 5000;
      fail({ clientAddress: 'newest' });

      expect(count("action = 'signInFailed'")).toBe(1000);
      expect(count("client_address = 'addr-0'")).toBe(0);
      expect(count("client_address IN ('addr-1', 'newest')")).toBe(2);
      expect(count("action = 'serverStart'")).toBe(1);
    });
  });

  describe('purge (AC-10)', () => {
    it('removes records older than 180 days and keeps those 180 days old or newer', () => {
      now = T0 - 180 * DAY - 1;
      add({ target: 'expired' });
      now = T0 - 180 * DAY;
      add({ target: 'boundary' });
      now = T0;
      add({ target: 'fresh' });

      log.purge();

      expect(entries().map(e => e.target)).toEqual(['fresh', 'boundary']);
    });

    it('judges a failed sign-in by its last attempt', () => {
      now = T0 - 180 * DAY - MINUTE;
      fail();
      now = T0 - 180 * DAY + MINUTE;
      fail();
      now = T0;

      log.purge();

      expect(entries()).toHaveLength(1);
      expect(entries()[0].attempts).toBe(2);
    });
  });

  describe('list and filters (AC-11, AC-12)', () => {
    const seed = () => {
      add({ actor: 'alice', serverId: SERVER_A, serverName: 'Old name', target: '1' });
      now = T0 + 1;
      add({ actor: 'Bob', serverId: SERVER_B, serverName: 'beta', target: '2' });
      now = T0 + 2;
      log.record({
        action: 'scheduledRestart',
        actorType: 'system',
        serverId: SERVER_A,
        serverName: 'Zulu',
        target: '3',
      });
      now = T0 + 3;
      fail();
    };
    const targets = (query: Parameters<AuditLog['list']>[0]) =>
      log.list(query).entries.map(e => e.target);

    it('pages 25 at a time, newest first, breaking ties by the later insert', () => {
      for (let i = 1; i <= 26; i++) add({ target: String(i) });

      const first = log.list({});
      const second = log.list({ page: 2 });

      expect(first).toMatchObject({ total: 26, page: 1, pageSize: 25 });
      expect(first.entries).toHaveLength(25);
      expect(first.entries[0].target).toBe('26');
      expect(second.entries.map(e => e.target)).toEqual(['1']);
      expect(log.list({ page: 3 }).entries).toEqual([]);
    });

    it('filters by operator, leaving out failed sign-ins and the scheduler', () => {
      seed();

      expect(targets({ actor: 'user:alice' })).toEqual(['1']);
      expect(targets({ actor: 'system' })).toEqual(['3']);
    });

    it('filters by server id across renames, alone and with an operator', () => {
      seed();

      expect(targets({ serverId: SERVER_A })).toEqual(['3', '1']);
      expect(targets({ serverId: SERVER_A, actor: 'user:alice' })).toEqual(['1']);
      expect(log.list({ serverId: SERVER_B, actor: 'user:alice' }).total).toBe(0);
    });

    it('shows failed sign-ins by default and hides them when switched off', () => {
      seed();

      expect(log.list({}).total).toBe(4);
      expect(targets({ failedSignIns: 'false' })).toEqual(['3', '2', '1']);
      expect(log.list({ failedSignIns: 'false' }).total).toBe(3);
    });

    it('names an existing server by its current name, a deleted one by its latest recorded', () => {
      add({ serverId: SERVER_A, serverName: 'Before rename' });
      add({ serverId: SERVER_B, serverName: 'First' });
      now = T0 + 1;
      add({ serverId: SERVER_B, serverName: 'Last' });
      const date = new Date(T0);
      dbi.db
        .insert(servers)
        .values({
          id: SERVER_A,
          name: 'Renamed',
          installPath: 'C:/dayz',
          profilePath: 'profiles',
          missionPath: 'mpmissions/x',
          createdAt: date,
          updatedAt: date,
        })
        .run();

      expect(log.filters().servers).toEqual([
        { id: SERVER_B, name: 'Last' },
        { id: SERVER_A, name: 'Renamed' },
      ]);
      // The records keep the name of the time.
      expect(entries().map(e => e.serverName)).toContain('Before rename');
    });

    it('offers each user and server once, A to Z, with the latest recorded server name', () => {
      seed();
      add({ actor: 'alice' });

      expect(log.filters()).toEqual({
        operators: ['alice', 'Bob'],
        servers: [
          { id: SERVER_B, name: 'beta' },
          { id: SERVER_A, name: 'Zulu' },
        ],
      });
    });
  });

  it('answers a filtered and an unfiltered page of 100,000 records within 500 ms (NFR-2)', () => {
    const insert = dbi.sqlite.prepare(
      `INSERT INTO audit_log (at, first_at, action, actor_type, actor, server_id, server_name)
       VALUES (?, ?, 'serverStart', 'user', ?, ?, 'S')`,
    );
    dbi.sqlite.transaction(() => {
      for (let i = 0; i < 100_000; i++) {
        insert.run(T0 + i, T0 + i, `user-${i % 5}`, i % 2 ? SERVER_A : SERVER_B);
      }
    })();
    const timed = (run: () => unknown) => {
      const start = performance.now();
      run();
      return performance.now() - start;
    };

    expect(timed(() => log.list({ page: 2000 }))).toBeLessThan(500);
    expect(
      timed(() => log.list({ actor: 'user:user-1', serverId: SERVER_A, failedSignIns: 'false' })),
    ).toBeLessThan(500);
  }, 30_000);
});
