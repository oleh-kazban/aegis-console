import { type SyntheticEvent, useRef, useState } from 'react';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { SteamSettingsDto, UpdateSteamSettingsDto } from '@aegis/api-contracts';

import { i18n, notifyApiError, notifySuccess, useEditableForm } from '../../../core';
import {
  buildSteamSettingsDto,
  resolveAccountErrors,
  type SteamFormValues,
  toSteamFormValues,
} from '../steam-settings.utils';

export type SteamSettingsFormState = Omit<
  ReturnType<typeof useSteamSettingsForm>,
  'registerForm' | 'handleSubmit' | 'hasChanges' | 'isSaving'
>;

export function useSteamSettingsForm(settings: SteamSettingsDto) {
  const queryClient = useQueryClient();

  const [values, setValues] = useState<SteamFormValues>(() => toSteamFormValues(settings));
  const [isUpdatingApiKey, setIsUpdatingApiKey] = useState(false);

  const updateInFlightRef = useRef(false);

  const patch = (changes: Partial<SteamFormValues>) => {
    setValues(prev => ({ ...prev, ...changes }));
  };

  const setField = <K extends keyof SteamFormValues & string>(
    key: K,
    value: SteamFormValues[K],
  ) => {
    patch({ [key]: value });
  };

  const updateMutation = useMutation({
    mutationFn: (dto: UpdateSteamSettingsDto) => apiClient.steam.updateSettings(dto),
    onSuccess: updated => {
      queryClient.setQueryData(['steam-settings'], updated);
      notifySuccess('STEAM_SETTINGS_UPDATED');
      patch({
        isChangingPassword: false,
        isChangingBranchPassword: false,
        clearApiKeyOnSave: false,
        steamPassword: '',
        branchPassword: '',
        steamWebApiKey: '',
      });
      setIsUpdatingApiKey(false);
      markSaved();
    },
    onError: (err: Error) => {
      if (!reportServerErrors(err)) notifyApiError(err, i18n.t('steam.toasts.saveFailed'));
    },
    onSettled: () => {
      updateInFlightRef.current = false;
    },
  });

  const {
    registerForm,
    hasChanges,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    markSaved,
  } = useEditableForm({
    values,
    baseline: toSteamFormValues(settings),
    toPayload: v => buildSteamSettingsDto(v, settings),
    validate: v =>
      resolveAccountErrors(v.authMode, v.steamUsername, v.steamPassword, settings.hasPassword),
    isPending: updateMutation.isPending,
  });

  const submitValidForm = () => {
    if (updateInFlightRef.current) return;
    updateInFlightRef.current = true;
    updateMutation.mutate(buildSteamSettingsDto(values, settings));
  };

  return {
    values,
    setField,
    registerForm,
    hasChanges,
    fieldErrors,
    isSaving: updateMutation.isPending,
    isUpdatingApiKey,
    handleSubmit: (e?: SyntheticEvent) => handleSubmit(e, submitValidForm),
    toggleCustomBranch: (checked: boolean) => {
      patch({ useCustomBranch: checked });
      if (!checked) {
        patch({ branch: 'public', branchPassword: '', isChangingBranchPassword: false });
      }
    },
    startPasswordChange: () => patch({ isChangingPassword: true }),
    cancelPasswordChange: () => patch({ isChangingPassword: false, steamPassword: '' }),
    startBranchPasswordChange: () => patch({ isChangingBranchPassword: true }),
    cancelBranchPasswordChange: () =>
      patch({ isChangingBranchPassword: false, branchPassword: '' }),
    startApiKeyUpdate: () => setIsUpdatingApiKey(true),
    cancelApiKeyUpdate: () => {
      setIsUpdatingApiKey(false);
      patch({ steamWebApiKey: '' });
    },
    markClearApiKey: () => patch({ clearApiKeyOnSave: true, steamWebApiKey: '' }),
    undoClearApiKey: () => patch({ clearApiKeyOnSave: false }),
  };
}
