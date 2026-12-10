import { createContext, useContext } from 'react';

import { type SteamAuthFailedEventDto, type SteamChallengeEventDto } from '@aegis/api-contracts';

import { resolveApiErrorMessage } from '../../../core/i18n/i18n';

export function failureError(failure: SteamAuthFailedEventDto) {
  return { errorCode: failure.code, params: { reason: failure.reason ?? 'unknown' } };
}

export function resolveAuthFailureMessage(failure: SteamAuthFailedEventDto): string {
  return resolveApiErrorMessage(failureError(failure)).description;
}

export interface SteamAuthChallengeState {
  activeChallenge: SteamChallengeEventDto | null;
  authFailure: SteamAuthFailedEventDto | null;
  clearAuthFailure: () => void;
  respondToChallenge: (code: string) => Promise<void>;
  abortChallenge: () => Promise<void>;
}

const noop = () => undefined;

/** Inert value outside a SteamGuardProvider: no challenge, nothing to do. */
export const SteamAuthChallengeContext = createContext<SteamAuthChallengeState>({
  activeChallenge: null,
  authFailure: null,
  clearAuthFailure: noop,
  respondToChallenge: () => Promise.resolve(),
  abortChallenge: () => Promise.resolve(),
});

export function useSteamAuthChallenge(): SteamAuthChallengeState {
  return useContext(SteamAuthChallengeContext);
}
