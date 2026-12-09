import type { ChildProcess } from 'node:child_process';

import {
  STEAM_AUTH_CHALLENGE_EVENT,
  STEAM_AUTH_CHALLENGE_EXPIRED_EVENT,
  STEAM_AUTH_STATUS_EVENT,
  STEAM_GUARD_TIMEOUT_SECONDS,
  type SteamChallengeType,
} from '@aegis/api-contracts';

import type { SseHub } from '../realtime/sse-hub';

import { killSteamCmd } from './steamcmd-signin';

export type SteamSessionStatusType =
  'UNAUTHENTICATED' | 'AUTHENTICATED' | 'CHALLENGE_REQUIRED' | 'EXPIRED';

export interface ActiveChallenge {
  challengeId: string;
  type: SteamChallengeType;
  process: ChildProcess;
  timeoutTimer: NodeJS.Timeout;
  createdAt: number;
  timeoutSeconds: number;
  onStatusChange?: (status: SteamSessionStatusType) => void;
}

function notFound(): Error {
  const err = new Error('Challenge session not found or has expired.');
  (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_NOT_FOUND_OR_EXPIRED';
  return err;
}

/** Tracks the Steam Guard challenges of running SteamCMD processes: detection, OTP, abort and expiry. */
export class SteamChallengeRegistry {
  private active = new Map<string, ActiveChallenge>();

  constructor(private hub: SseHub) {}

  public get size(): number {
    return this.active.size;
  }

  public detected(
    challengeId: string,
    type: SteamChallengeType,
    process: ChildProcess,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): void {
    if (this.active.has(challengeId)) {
      return;
    }

    const timeoutSeconds = STEAM_GUARD_TIMEOUT_SECONDS;
    const createdAt = Date.now();

    const timeoutTimer = setTimeout(() => {
      this.expire(challengeId, onStatusChange);
    }, timeoutSeconds * 1000);

    this.active.set(challengeId, {
      challengeId,
      type,
      process,
      timeoutTimer,
      createdAt,
      timeoutSeconds,
      onStatusChange,
    });

    if (onStatusChange) onStatusChange('CHALLENGE_REQUIRED');
    this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'CHALLENGE_REQUIRED' });

    this.hub.broadcast(STEAM_AUTH_CHALLENGE_EVENT, {
      challengeId,
      type,
      timeoutSeconds,
      createdAt: new Date(createdAt).toISOString(),
    });
  }

  public submitOtp(challengeId: string, code: string): void {
    const challenge = this.active.get(challengeId);

    if (!challenge) {
      throw notFound();
    }

    const { process } = challenge;
    if (process.killed || !process.stdin || process.stdin.destroyed || !process.stdin.writable) {
      this.cleanup(challengeId);
      const err = new Error('SteamCMD process has already exited or stdin is unwritable.');
      (err as unknown as { errorCode: string }).errorCode = 'CHALLENGE_PROCESS_INVALID';
      throw err;
    }

    process.stdin.write(`${code.trim()}\n`);
  }

  public abort(challengeId: string): void {
    const challenge = this.active.get(challengeId);
    if (!challenge) {
      throw notFound();
    }

    killSteamCmd(challenge.process);

    this.cleanup(challengeId);
    challenge.onStatusChange?.('UNAUTHENTICATED');
    this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'UNAUTHENTICATED' });
    this.hub.broadcast(STEAM_AUTH_CHALLENGE_EXPIRED_EVENT, { challengeId });
  }

  private expire(
    challengeId: string,
    onStatusChange?: (status: SteamSessionStatusType) => void,
  ): void {
    const challenge = this.active.get(challengeId);
    if (challenge) {
      killSteamCmd(challenge.process);
      this.cleanup(challengeId);
      if (onStatusChange) onStatusChange('EXPIRED');
      this.hub.broadcast(STEAM_AUTH_STATUS_EVENT, { status: 'EXPIRED' });
      this.hub.broadcast(STEAM_AUTH_CHALLENGE_EXPIRED_EVENT, { challengeId });
    }
  }

  public cleanup(challengeId: string): void {
    const challenge = this.active.get(challengeId);
    if (challenge) {
      clearTimeout(challenge.timeoutTimer);
      this.active.delete(challengeId);
    }
  }
}
