import { useEffect, useState } from 'react';

import { apiClient } from '@aegis/api-client';
import {
  type SteamAuthFailedEventDto,
  steamAuthFailedEventSchema,
  type SteamChallengeEventDto,
} from '@aegis/api-contracts';

import { resolveApiErrorMessage } from '../../../core/i18n/i18n';
import {
  notifyApiError,
  notifyBackground,
  notifyInfo,
  notifySuccess,
} from '../../../core/notifications/notify';
import { REALTIME_SSE_PATH } from '../../../core/realtime/realtime-connection';
import { requestSseTicket } from '../../../core/realtime/sse-ticket';

import { useInvalidateSteamSettings } from './useInvalidateSteamSettings';

function failureError(failure: SteamAuthFailedEventDto) {
  return { errorCode: failure.code, params: { reason: failure.reason ?? 'unknown' } };
}

export function resolveAuthFailureMessage(failure: SteamAuthFailedEventDto): string {
  return resolveApiErrorMessage(failureError(failure)).description;
}

export function useSteamAuthChallenge() {
  const invalidateSteamSettings = useInvalidateSteamSettings();
  const [activeChallenge, setActiveChallenge] = useState<SteamChallengeEventDto | null>(null);
  const [authFailure, setAuthFailure] = useState<SteamAuthFailedEventDto | null>(null);

  useEffect(() => {
    let eventSource: EventSource | null = null;
    let cancelled = false;

    // DSM-00348: open the stream with a single-use ticket; the access token never goes in a URL.
    const subscribe = (ticket: string | null) => {
      if (cancelled || !ticket) {
        return;
      }
      eventSource = new EventSource(`${REALTIME_SSE_PATH}?ticket=${encodeURIComponent(ticket)}`);

      eventSource.addEventListener('steam.auth.challenge', (e: MessageEvent) => {
        try {
          const payload: SteamChallengeEventDto = JSON.parse(e.data);
          setActiveChallenge(payload);

          if (payload.type === 'OTP_CODE') {
            notifyInfo(
              'Steam Guard Verification',
              'Steam Guard code required. Enter the verification code sent to your email/app.',
            );
          } else {
            notifyInfo(
              'Steam Guard Confirmation',
              'Steam Guard confirmation required. Open your Steam Mobile App and approve the sign-in prompt.',
            );
          }
        } catch {
          // Ignore parse errors
        }
      });

      eventSource.addEventListener('steam.auth.challenge.expired', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          setActiveChallenge(prev => (prev?.challengeId === payload.challengeId ? null : prev));
        } catch {
          setActiveChallenge(null);
        }
      });

      eventSource.addEventListener('steam.auth.status', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          if (payload.status === 'AUTHENTICATED') {
            setActiveChallenge(null);
            notifySuccess('STEAM_AUTH_SUCCESS');
          }
          if (payload.status === 'AUTHENTICATED' || payload.status === 'CHALLENGE_REQUIRED') {
            setAuthFailure(null);
          }
          invalidateSteamSettings();
        } catch {
          // Ignore
        }
      });

      eventSource.addEventListener('steam.auth.failed', (e: MessageEvent) => {
        try {
          const parsed = steamAuthFailedEventSchema.safeParse(JSON.parse(e.data));
          if (!parsed.success) {
            return;
          }
          setActiveChallenge(null);
          setAuthFailure(parsed.data);
          const failure = failureError(parsed.data);
          const { title, description } = resolveApiErrorMessage(failure);
          notifyApiError(failure);
          notifyBackground({
            id: 'steam.auth.failed',
            title,
            description,
            severity: 'danger',
          });
          invalidateSteamSettings();
        } catch {
          // Ignore parse errors
        }
      });
    };

    void requestSseTicket().then(ticket => {
      try {
        subscribe(ticket);
      } catch {
        // EventSource initialization failed (e.g. in test environment)
      }
    });

    return () => {
      cancelled = true;
      eventSource?.close();
    };
  }, [invalidateSteamSettings]);

  const respondToChallenge = async (code: string) => {
    if (!activeChallenge) return;
    try {
      await apiClient.steam.respondChallenge({
        challengeId: activeChallenge.challengeId,
        code,
      });
      notifySuccess('STEAM_CHALLENGE_SUBMITTED');
    } catch (err) {
      notifyApiError(err, 'Failed to Submit 2FA Code');
      throw err;
    }
  };

  const abortChallenge = async () => {
    if (!activeChallenge) return;
    const challengeId = activeChallenge.challengeId;
    setActiveChallenge(null);
    try {
      await apiClient.steam.abortChallenge({ challengeId });
      notifySuccess('STEAM_CHALLENGE_ABORTED');
    } catch (err) {
      notifyApiError(err, 'Failed to Cancel Challenge');
    }
  };

  return {
    activeChallenge,
    authFailure,
    clearAuthFailure: () => setAuthFailure(null),
    isModalOpen: activeChallenge !== null,
    respondToChallenge,
    abortChallenge,
  };
}
