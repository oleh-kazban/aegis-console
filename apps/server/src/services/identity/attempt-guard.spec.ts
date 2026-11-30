import { describe, expect, it } from 'vitest';

import { LoginAttemptGuard } from './attempt-guard';

const T0 = 1_700_000_000_000;
const MINUTE = 60_000;

function setup(options: { maxEntries?: number; ttlMs?: number } = {}) {
  const clock = { now: T0 };
  const guard = new LoginAttemptGuard({ now: () => clock.now, ...options });
  const fail = (key: string, times = 1) => {
    for (let i = 0; i < times; i++) guard.recordFailure(key);
  };
  return { clock, guard, fail };
}

describe('LoginAttemptGuard delay curve (AC-7, AC-8)', () => {
  it('allows an unknown key', () => {
    const { guard } = setup();

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('allows the key after four failures', () => {
    const { guard, fail } = setup();

    fail('u:1', 4);

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('refuses for 1 second after the fifth failure', () => {
    const { guard, fail } = setup();

    fail('u:1', 5);

    expect(guard.check('u:1')).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('doubles the delay with each further failure and stops at 30 seconds', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 4);
    const seen: unknown[] = [];

    for (let i = 0; i < 7; i++) {
      fail('u:1');
      const result = guard.check('u:1');
      seen.push(result.allowed ? 'allowed' : result.retryAfterSeconds);
      clock.now += 30_000;
    }

    expect(seen).toEqual([1, 2, 4, 8, 16, 30, 30]);
  });

  it('allows again exactly when the delay ends and refuses one millisecond earlier', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 5);

    clock.now = T0 + 999;
    expect(guard.check('u:1').allowed).toBe(false);

    clock.now = T0 + 1000;
    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('rounds the remaining seconds up and never reports less than 1', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 8);

    clock.now = T0 + 1500;
    expect(guard.check('u:1')).toEqual({ allowed: false, retryAfterSeconds: 7 });

    clock.now = T0 + 7999;
    expect(guard.check('u:1')).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('does not extend the delay when checks are refused', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 5);

    for (const offset of [100, 400, 800, 999]) {
      clock.now = T0 + offset;
      guard.check('u:1');
    }

    clock.now = T0 + 1000;
    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('does not count refused checks as failures', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 5);
    for (let i = 0; i < 20; i++) guard.check('u:1');

    clock.now = T0 + 1000;
    fail('u:1');

    expect(guard.check('u:1')).toEqual({ allowed: false, retryAfterSeconds: 2 });
  });

  it('keeps one counter per key', () => {
    const { guard, fail } = setup();

    fail('u:1', 5);

    expect(guard.check('u:2')).toEqual({ allowed: true });
    expect(guard.check('l:abc')).toEqual({ allowed: true });
  });

  it('gives a login key the same curve as an account key', () => {
    const { clock, guard, fail } = setup();
    fail('l:abc', 5);
    expect(guard.check('l:abc')).toEqual({ allowed: false, retryAfterSeconds: 1 });

    clock.now += 1000;
    fail('l:abc');

    expect(guard.check('l:abc')).toEqual({ allowed: false, retryAfterSeconds: 2 });
  });
});

describe('LoginAttemptGuard reset (AC-9)', () => {
  it('resets the counter after a success', () => {
    const { guard, fail } = setup();
    fail('u:1', 4);

    guard.recordSuccess('u:1');
    fail('u:1', 4);

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('lifts a running delay on success', () => {
    const { guard, fail } = setup();
    fail('u:1', 5);

    guard.recordSuccess('u:1');

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('removes the entry on success and tolerates an unknown key', () => {
    const { guard, fail } = setup();
    fail('u:1');

    guard.recordSuccess('u:1');
    guard.recordSuccess('u:never-seen');

    expect(guard.size).toBe(0);
  });

  it('restarts the failure count after 15 minutes without a failure', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 4);

    clock.now = T0 + 15 * MINUTE;
    fail('u:1', 4);

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('keeps the failure count one millisecond before 15 minutes', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 4);

    clock.now = T0 + 15 * MINUTE - 1;
    fail('u:1');

    expect(guard.check('u:1').allowed).toBe(false);
  });

  it('measures the 15 minutes from the last failure', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 3);
    clock.now = T0 + 10 * MINUTE;
    fail('u:1');

    clock.now = T0 + 20 * MINUTE;
    fail('u:1');

    expect(guard.check('u:1')).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('forgets earlier failures when the gap before a failure is 16 minutes', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 3);
    clock.now = T0 + 16 * MINUTE;
    fail('u:1');

    clock.now = T0 + 17 * MINUTE;
    fail('u:1');

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });

  it('drops an expired entry on check', () => {
    const { clock, guard, fail } = setup();
    fail('u:1', 5);

    clock.now = T0 + 15 * MINUTE;

    expect(guard.check('u:1')).toEqual({ allowed: true });
    expect(guard.size).toBe(0);
  });

  it('honours a custom ttl', () => {
    const { clock, guard, fail } = setup({ ttlMs: 5_000 });
    fail('u:1', 4);

    clock.now = T0 + 5_000;
    fail('u:1');

    expect(guard.check('u:1')).toEqual({ allowed: true });
  });
});

describe('LoginAttemptGuard table size (AC-10)', () => {
  it('counts the entries', () => {
    const { guard, fail } = setup();

    fail('u:a');
    fail('u:b');
    fail('u:a');

    expect(guard.size).toBe(2);
  });

  it('drops the entry closest to expiry when the table is full', () => {
    const { clock, guard, fail } = setup({ maxEntries: 3 });
    fail('u:a', 5);
    clock.now += 1;
    fail('u:b', 5);
    clock.now += 1;
    fail('u:c', 5);
    clock.now += 1;

    fail('u:d', 5);

    expect(guard.size).toBe(3);
    expect(guard.check('u:a')).toEqual({ allowed: true });
    expect(guard.check('u:b').allowed).toBe(false);
    expect(guard.check('u:c').allowed).toBe(false);
    expect(guard.check('u:d').allowed).toBe(false);
  });

  it('moves a key that fails again to the back of the expiry order', () => {
    const { clock, guard, fail } = setup({ maxEntries: 3 });
    fail('u:a', 5);
    clock.now += 1;
    fail('u:b', 5);
    clock.now += 1;
    fail('u:c', 5);
    clock.now += 1;
    fail('u:a');
    clock.now += 1;

    fail('u:d', 5);

    expect(guard.size).toBe(3);
    expect(guard.check('u:b')).toEqual({ allowed: true });
    expect(guard.check('u:a').allowed).toBe(false);
    expect(guard.check('u:c').allowed).toBe(false);
    expect(guard.check('u:d').allowed).toBe(false);
  });

  it('does not drop anything when a known key fails on a full table', () => {
    const { guard, fail } = setup({ maxEntries: 2 });
    fail('u:a', 5);
    fail('u:b', 5);

    fail('u:a');

    expect(guard.size).toBe(2);
    expect(guard.check('u:b').allowed).toBe(false);
  });

  it('never holds more than 10 000 entries by default and drops the closest to expiry', () => {
    const { guard, fail } = setup();
    fail('u:k0', 5);
    for (let i = 1; i < 10_000; i++) fail(`u:k${i}`);

    fail('u:last', 5);

    expect(guard.size).toBe(10_000);
    expect(guard.check('u:k0')).toEqual({ allowed: true });
    expect(guard.check('u:last').allowed).toBe(false);
  });
});

describe('LoginAttemptGuard expired entries', () => {
  it('drops expired entries when another key records a failure and keeps live ones', () => {
    const { clock, guard, fail } = setup({ ttlMs: 10_000 });
    fail('old-1');
    fail('old-2');
    clock.now += 6_000;
    fail('live', 4);
    clock.now += 5_000;

    fail('new');

    expect(guard.size).toBe(2);
    fail('live');
    expect(guard.check('live').allowed).toBe(false);
  });

  it('drops an expired entry instead of evicting a live one on a full table', () => {
    const { clock, guard, fail } = setup({ maxEntries: 3, ttlMs: 10_000 });
    fail('old', 4);
    clock.now += 6_000;
    fail('live-1', 4);
    fail('live-2', 4);
    clock.now += 5_000;

    fail('live-3', 4);

    expect(guard.size).toBe(3);
    fail('live-1');
    fail('live-2');
    expect(guard.check('live-1').allowed).toBe(false);
    expect(guard.check('live-2').allowed).toBe(false);
  });
});

describe('LoginAttemptGuard eviction by key kind (unknown names go first)', () => {
  const blocked = (guard: LoginAttemptGuard, key: string) => !guard.check(key).allowed;

  it('evicts the oldest unknown-name entry and keeps the account entry', () => {
    const { clock, guard, fail } = setup({ maxEntries: 3 });
    fail('u:acct', 5);
    clock.now += 1;
    fail('l:one', 5);
    clock.now += 1;
    fail('l:two', 5);
    clock.now += 1;

    fail('l:three', 5);

    expect(guard.size).toBe(3);
    expect(blocked(guard, 'u:acct')).toBe(true);
    expect(blocked(guard, 'l:one')).toBe(false);
    expect(blocked(guard, 'l:two')).toBe(true);
    expect(blocked(guard, 'l:three')).toBe(true);
  });

  it('never evicts an account entry while flooding with distinct unknown names', () => {
    const { guard, fail } = setup({ maxEntries: 5 });
    fail('u:first', 5);
    fail('u:second', 5);

    for (let i = 0; i < 50; i++) fail(`l:flood-${i}`);

    expect(guard.size).toBe(5);
    expect(blocked(guard, 'u:first')).toBe(true);
    expect(blocked(guard, 'u:second')).toBe(true);
  });

  it('evicts an unknown-name entry when a new account key arrives on a full table', () => {
    const { clock, guard, fail } = setup({ maxEntries: 3 });
    fail('u:old', 5);
    clock.now += 1;
    fail('l:a', 5);
    clock.now += 1;
    fail('l:b', 5);
    clock.now += 1;

    fail('u:new', 5);

    expect(guard.size).toBe(3);
    expect(blocked(guard, 'u:old')).toBe(true);
    expect(blocked(guard, 'l:a')).toBe(false);
    expect(blocked(guard, 'l:b')).toBe(true);
    expect(blocked(guard, 'u:new')).toBe(true);
  });

  it('evicts the oldest account entry when the table holds account entries only', () => {
    const { clock, guard, fail } = setup({ maxEntries: 2 });
    fail('u:a', 5);
    clock.now += 1;
    fail('u:b', 5);
    clock.now += 1;

    fail('u:c', 5);

    expect(guard.size).toBe(2);
    expect(blocked(guard, 'u:a')).toBe(false);
    expect(blocked(guard, 'u:b')).toBe(true);
    expect(blocked(guard, 'u:c')).toBe(true);
  });
});
