import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { apiClient } from '@aegis/api-client';
import {
  STEAM_AUTH_CHALLENGE_EVENT,
  STEAM_AUTH_CHALLENGE_EXPIRED_EVENT,
  STEAM_AUTH_FAILED_EVENT,
  STEAM_AUTH_STATUS_EVENT,
  type SteamAuthFailedEventDto,
  steamAuthFailedEventSchema,
  type SteamChallengeEventDto,
  steamChallengeEventSchema,
} from '@aegis/api-contracts';

import { i18n, resolveApiErrorMessage } from '../../../core/i18n/i18n';
import {
  notifyApiError,
  notifyBackground,
  notifyError,
  notifySuccess,
} from '../../../core/notifications/notify';
import { useRealtimeEvent } from '../../../core/realtime/realtime-events.context';
import { SteamGuardChallengeModal } from '../components/SteamGuardChallengeModal';

import { useInvalidateSteamSettings } from './useInvalidateSteamSettings';
import { failureError, SteamAuthChallengeContext } from './useSteamAuthChallenge';

/** Extra seconds after `timeoutSeconds` before the challenge is cleared locally (no replay on reconnect). */
export const STEAM_GUARD_LOCAL_GRACE_SECONDS = 2;

function readField(data: unknown, key: string): unknown {
  return typeof data === 'object' && data !== null
    ? (data as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Owns the Steam Guard challenge for the whole signed-in shell: listens on the shared realtime
 * stream, raises the outcome toasts and renders the single code dialog.
 */
export function SteamGuardProvider({ children }: { children: ReactNode }) {
  const invalidateSteamSettings = useInvalidateSteamSettings();
  const [activeChallenge, setActiveChallenge] = useState<SteamChallengeEventDto | null>(null);
  const [authFailure, setAuthFailure] = useState<SteamAuthFailedEventDto | null>(null);
  const [dialogChallenge, setDialogChallenge] = useState<SteamChallengeEventDto | null>(null);
  // Browser-side arrival time: the countdown must not depend on the server clock.
  const receivedAt = useRef(0);
  const liveId = useRef<string | undefined>(undefined);

  const challengeId = activeChallenge?.challengeId;
  const timeoutSeconds = activeChallenge?.timeoutSeconds;
  const dialogOpen = challengeId !== undefined && dialogChallenge?.challengeId === challengeId;

  const setChallenge = useCallback((next: SteamChallengeEventDto | null) => {
    liveId.current = next?.challengeId;
    setActiveChallenge(next);
  }, []);

  // Ends an unanswered challenge. A no-op when it is already gone (aborted, answered, failed, or
  // the other of event and timer fired first), so the feedback is raised once.
  const expireChallenge = useCallback(
    (id?: unknown) => {
      if (liveId.current === undefined || (id !== undefined && id !== liveId.current)) return;
      setChallenge(null);
      const title = i18n.t('steam.toasts.challengeExpiredTitle');
      const description = i18n.t('steam.toasts.challengeExpiredDescription');
      notifyError(title, description);
      notifyBackground({ id: 'steam.auth.expired', title, description, severity: 'danger' });
    },
    [setChallenge],
  );

  useEffect(() => {
    if (challengeId === undefined || timeoutSeconds === undefined) return;
    const timer = setTimeout(
      () => expireChallenge(challengeId),
      (timeoutSeconds + STEAM_GUARD_LOCAL_GRACE_SECONDS) * 1000,
    );
    return () => clearTimeout(timer);
  }, [challengeId, timeoutSeconds, expireChallenge]);

  // The opener (notice button) unmounts with the challenge; keep focus off <body>.
  const previousChallengeId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const ended = previousChallengeId.current !== undefined && challengeId === undefined;
    previousChallengeId.current = challengeId;
    if (!ended) return;
    const main = document.querySelector<HTMLElement>('main');
    if (main && (document.activeElement === document.body || document.activeElement === null)) {
      main.tabIndex = -1;
      main.focus();
    }
  }, [challengeId]);

  useRealtimeEvent(STEAM_AUTH_CHALLENGE_EVENT, data => {
    const parsed = steamChallengeEventSchema.safeParse(data);
    if (!parsed.success) return;
    receivedAt.current = Date.now();
    setChallenge(parsed.data);
  });

  useRealtimeEvent(STEAM_AUTH_CHALLENGE_EXPIRED_EVENT, data => {
    expireChallenge(readField(data, 'challengeId'));
  });

  useRealtimeEvent(STEAM_AUTH_STATUS_EVENT, data => {
    const status = readField(data, 'status');
    if (status === 'AUTHENTICATED') {
      setChallenge(null);
      notifySuccess('STEAM_AUTH_SUCCESS');
    }
    if (status === 'AUTHENTICATED' || status === 'CHALLENGE_REQUIRED') {
      setAuthFailure(null);
    }
    invalidateSteamSettings();
  });

  useRealtimeEvent(STEAM_AUTH_FAILED_EVENT, data => {
    const parsed = steamAuthFailedEventSchema.safeParse(data);
    if (!parsed.success) return;
    setChallenge(null);
    setAuthFailure(parsed.data);
    const failure = failureError(parsed.data);
    const { title, description } = resolveApiErrorMessage(failure);
    notifyApiError(failure);
    notifyBackground({ id: 'steam.auth.failed', title, description, severity: 'danger' });
    invalidateSteamSettings();
  });

  const value = useMemo(() => {
    const respondToChallenge = async (code: string) => {
      if (!activeChallenge) return;
      try {
        await apiClient.steam.respondChallenge({ challengeId: activeChallenge.challengeId, code });
        notifySuccess('STEAM_CHALLENGE_SUBMITTED');
      } catch (err) {
        notifyApiError(err, i18n.t('steam.toasts.submitFailed'));
        throw err;
      }
    };

    const abortChallenge = async () => {
      if (!activeChallenge) return;
      const abortedId = activeChallenge.challengeId;
      setChallenge(null);
      try {
        await apiClient.steam.abortChallenge({ challengeId: abortedId });
        notifySuccess('STEAM_CHALLENGE_ABORTED');
      } catch (err) {
        notifyApiError(err, i18n.t('steam.toasts.cancelFailed'));
      }
    };

    return {
      activeChallenge,
      authFailure,
      clearAuthFailure: () => setAuthFailure(null),
      isModalOpen: dialogOpen,
      respondToChallenge,
      abortChallenge,
      openDialog: () => {
        if (!activeChallenge) return;
        // Remaining time, so the dialog ends together with the challenge (at least 1 s: the bar divides by it).
        const elapsed = (Date.now() - receivedAt.current) / 1000;
        const remaining = Math.max(1, Math.ceil(activeChallenge.timeoutSeconds - elapsed));
        setDialogChallenge({
          ...activeChallenge,
          timeoutSeconds: Math.min(activeChallenge.timeoutSeconds, remaining),
        });
      },
    };
  }, [activeChallenge, authFailure, dialogOpen, setChallenge]);

  return (
    <SteamAuthChallengeContext.Provider value={value}>
      {children}
      <SteamGuardChallengeModal
        challenge={dialogOpen ? dialogChallenge : null}
        onSubmitOtp={value.respondToChallenge}
        onAbort={value.abortChallenge}
      />
    </SteamAuthChallengeContext.Provider>
  );
}
