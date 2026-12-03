import { useRef, useState } from 'react';

import { useMutation } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { SteamDiagnosticsResultDto } from '@aegis/api-contracts';

import { notifyApiError, notifyInfo, notifySuccess } from '../../../core';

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
      notifyApiError(err, 'Failed to Clear Session Tokens');
    },
    onSettled: () => {
      clearSessionInFlightRef.current = false;
    },
  });

  const loginSessionMutation = useMutation({
    mutationFn: () => apiClient.steam.loginSession(),
    onSuccess: () => {
      notifyInfo(
        'Authentication Initiated',
        'SteamCMD is establishing an authenticated session. Follow any Steam Guard prompts on your screen or mobile device.',
      );
    },
    onError: (err: Error) => {
      notifyApiError(err, 'Failed to Initiate Steam Login');
    },
    onSettled: () => {
      loginSessionInFlightRef.current = false;
    },
  });

  const diagMutation = useMutation({
    mutationFn: () => apiClient.steam.runDiagnostics(),
    onMutate: () => {
      setDiagResult(null);
      setIsDiagOpen(true);
      notifyInfo(
        'Diagnostics Initiated',
        'Validating SteamCMD binary, storage volumes, and probing Valve network latency...',
      );
    },
    onSuccess: result => {
      setDiagResult(result);
      if (result.success) {
        notifySuccess('STEAM_DIAGNOSTICS_COMPLETED');
      } else {
        notifyApiError(
          new Error(
            'Diagnostics completed with issues. Review individual checks and execution logs below.',
          ),
          'Diagnostics Issues Detected',
        );
      }
    },
    onError: (err: Error) => {
      notifyApiError(err, 'Failed to Run SteamCMD Diagnostics');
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

  const handleRunDiagnostics = () => {
    if (diagMutation.isPending || diagInFlightRef.current) return;
    diagInFlightRef.current = true;
    diagMutation.mutate();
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
    closeDiag: () => setIsDiagOpen(false),
  };
}
