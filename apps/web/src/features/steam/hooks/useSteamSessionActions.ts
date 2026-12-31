import { useRef, useState } from 'react';

import { useMutation } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { SteamDiagnosticsResultDto } from '@aegis/api-contracts';

import { i18n, notifyApiError, notifyInfo, notifySuccess } from '../../../core';

import { useInvalidateSteamSettings } from './useInvalidateSteamSettings';

interface UseSteamSessionActionsOptions {
  clearAuthFailure: () => void;
}

export function useSteamSessionActions({ clearAuthFailure }: UseSteamSessionActionsOptions) {
  const invalidateSteamSettings = useInvalidateSteamSettings();

  const [isDiagOpen, setIsDiagOpen] = useState(false);
  const [diagResult, setDiagResult] = useState<SteamDiagnosticsResultDto | null>(null);
  const clearSessionInFlightRef = useRef(false);
  const loginSessionInFlightRef = useRef(false);
  const diagInFlightRef = useRef(false);

  const clearSessionMutation = useMutation({
    mutationFn: () => apiClient.steam.clearSession(),
    onSuccess: () => {
      invalidateSteamSettings();
      notifySuccess('STEAM_SESSION_CLEARED');
    },
    onError: (err: Error) => {
      notifyApiError(err, i18n.t('steam.toasts.clearFailed'));
    },
    onSettled: () => {
      clearSessionInFlightRef.current = false;
    },
  });

  const loginSessionMutation = useMutation({
    mutationFn: () => apiClient.steam.loginSession(),
    onSuccess: () => {
      notifyInfo(
        i18n.t('steam.toasts.loginStartedTitle'),
        i18n.t('steam.toasts.loginStartedDescription'),
      );
    },
    onError: (err: Error) => {
      notifyApiError(err, i18n.t('steam.toasts.loginFailed'));
    },
    onSettled: () => {
      loginSessionInFlightRef.current = false;
    },
  });

  const diagMutation = useMutation({
    // The variable is the saved SteamCMD path this run checks; the version belongs to it only.
    mutationFn: (_checkedPath?: string | null) => apiClient.steam.runDiagnostics(),
    onMutate: () => {
      setDiagResult(null);
      setIsDiagOpen(true);
      notifyInfo(
        i18n.t('steam.toasts.diagStartedTitle'),
        i18n.t('steam.toasts.diagStartedDescription'),
      );
    },
    onSuccess: result => {
      setDiagResult(result);
      if (result.success) {
        notifySuccess('STEAM_DIAGNOSTICS_COMPLETED');
      } else {
        notifyApiError(
          new Error(i18n.t('steam.toasts.diagIssuesDescription')),
          i18n.t('steam.toasts.diagIssuesTitle'),
        );
      }
    },
    onError: (err: Error) => {
      notifyApiError(err, i18n.t('steam.toasts.diagFailed'));
    },
    onSettled: () => {
      diagInFlightRef.current = false;
    },
  });

  const handleClearSession = () => {
    if (clearSessionMutation.isPending || clearSessionInFlightRef.current) return;
    clearSessionInFlightRef.current = true;
    clearSessionMutation.mutate();
  };

  const handleLoginSession = () => {
    if (loginSessionMutation.isPending || loginSessionInFlightRef.current) return;
    loginSessionInFlightRef.current = true;
    clearAuthFailure();
    loginSessionMutation.mutate();
  };

  const handleRunDiagnostics = (checkedPath?: string | null) => {
    if (diagMutation.isPending || diagInFlightRef.current) return;
    diagInFlightRef.current = true;
    diagMutation.mutate(checkedPath);
  };

  return {
    handleClearSession,
    isClearingSession: clearSessionMutation.isPending,
    handleLoginSession,
    isLoggingIn: loginSessionMutation.isPending,
    handleRunDiagnostics,
    isRunningDiagnostics: diagMutation.isPending,
    isDiagOpen,
    diagResult,
    diagCheckedPath: diagMutation.variables,
    closeDiag: () => setIsDiagOpen(false),
  };
}
