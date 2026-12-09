import type { ChildProcess } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STEAM_GUARD_TIMEOUT_SECONDS } from '@aegis/api-contracts';

import type { SseHub } from '../realtime/sse-hub';

import { SteamChallengeRegistry } from './steam-challenge';

const killSteamCmd = vi.fn();
vi.mock('./steamcmd-signin', () => ({ killSteamCmd: (p: unknown) => killSteamCmd(p) }));

const proc = (over: Record<string, unknown> = {}) =>
  ({
    killed: false,
    stdin: { destroyed: false, writable: true, write: vi.fn() },
    ...over,
  }) as unknown as ChildProcess;

describe('SteamChallengeRegistry', () => {
  let hub: SseHub;
  let reg: SteamChallengeRegistry;
  const events = () => vi.mocked(hub.broadcast).mock.calls.map(c => [c[0], c[1]]);

  beforeEach(() => {
    vi.useFakeTimers();
    killSteamCmd.mockReset();
    hub = { broadcast: vi.fn() } as unknown as SseHub;
    reg = new SteamChallengeRegistry(hub);
  });
  afterEach(() => vi.useRealTimers());

  it('registers once, notifies status, then broadcasts status before the challenge', () => {
    const onStatus = vi.fn();
    reg.detected('c1', 'otp' as never, proc(), onStatus);
    reg.detected('c1', 'otp' as never, proc(), onStatus);
    expect(reg.size).toBe(1);
    expect(onStatus).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenCalledWith('CHALLENGE_REQUIRED');
    expect(events().map(e => e[0])).toEqual(['steam.auth.status', 'steam.auth.challenge']);
    expect(events()[1][1]).toMatchObject({
      challengeId: 'c1',
      timeoutSeconds: STEAM_GUARD_TIMEOUT_SECONDS,
    });
  });

  it('writes the trimmed code to stdin', () => {
    const p = proc();
    reg.detected('c1', 'otp' as never, p);
    reg.submitOtp('c1', ' 12AB\n');
    expect(p.stdin?.write).toHaveBeenCalledWith('12AB\n');
  });

  it('rejects an unknown challenge with CHALLENGE_NOT_FOUND_OR_EXPIRED', () => {
    expect(() => reg.submitOtp('x', '1')).toThrow(
      expect.objectContaining({ errorCode: 'CHALLENGE_NOT_FOUND_OR_EXPIRED' }),
    );
    expect(() => reg.abort('x')).toThrow(
      expect.objectContaining({ errorCode: 'CHALLENGE_NOT_FOUND_OR_EXPIRED' }),
    );
  });

  it.each([
    ['killed', { killed: true }],
    ['no stdin', { stdin: null }],
    ['destroyed stdin', { stdin: { destroyed: true, writable: true } }],
    ['unwritable stdin', { stdin: { destroyed: false, writable: false } }],
  ])('drops the challenge and throws CHALLENGE_PROCESS_INVALID when %s', (_n, over) => {
    reg.detected('c1', 'otp' as never, proc(over));
    expect(() => reg.submitOtp('c1', '1')).toThrow(
      expect.objectContaining({ errorCode: 'CHALLENGE_PROCESS_INVALID' }),
    );
    expect(reg.size).toBe(0);
  });

  it('abort kills, clears the timer and broadcasts UNAUTHENTICATED before expired', () => {
    const p = proc();
    const onStatus = vi.fn();
    reg.detected('c1', 'otp' as never, p, onStatus);
    vi.mocked(hub.broadcast).mockClear();
    onStatus.mockClear();
    reg.abort('c1');
    expect(killSteamCmd).toHaveBeenCalledWith(p);
    expect(onStatus).toHaveBeenCalledWith('UNAUTHENTICATED');
    expect(events()).toEqual([
      ['steam.auth.status', { status: 'UNAUTHENTICATED' }],
      ['steam.auth.challenge.expired', { challengeId: 'c1' }],
    ]);
    expect(reg.size).toBe(0);
    vi.advanceTimersByTime(STEAM_GUARD_TIMEOUT_SECONDS * 1000 + 1);
    expect(killSteamCmd).toHaveBeenCalledTimes(1);
  });

  it('expires after the timeout: kills, EXPIRED status, then expired event', () => {
    const p = proc();
    const onStatus = vi.fn();
    reg.detected('c1', 'otp' as never, p, onStatus);
    vi.mocked(hub.broadcast).mockClear();
    vi.advanceTimersByTime(STEAM_GUARD_TIMEOUT_SECONDS * 1000);
    expect(killSteamCmd).toHaveBeenCalledWith(p);
    expect(onStatus).toHaveBeenLastCalledWith('EXPIRED');
    expect(events()).toEqual([
      ['steam.auth.status', { status: 'EXPIRED' }],
      ['steam.auth.challenge.expired', { challengeId: 'c1' }],
    ]);
    expect(reg.size).toBe(0);
  });

  it('cleanup cancels the timer silently and ignores unknown ids', () => {
    reg.detected('c1', 'otp' as never, proc());
    vi.mocked(hub.broadcast).mockClear();
    reg.cleanup('c1');
    reg.cleanup('nope');
    vi.advanceTimersByTime(STEAM_GUARD_TIMEOUT_SECONDS * 1000 + 1);
    expect(reg.size).toBe(0);
    expect(hub.broadcast).not.toHaveBeenCalled();
    expect(killSteamCmd).not.toHaveBeenCalled();
  });
});
