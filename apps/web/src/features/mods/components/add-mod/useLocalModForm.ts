import { type RefObject, useRef, useState } from 'react';

import { useMutation } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { type AddServerModDto, MOD_SOURCE_TYPE, type ModLoadTarget } from '@aegis/api-contracts';
import {
  type DiscardGuard,
  i18n,
  notifyApiError,
  notifySuccess,
  useEditableForm,
  usePublishDiscardGuard,
} from '@aegis/web/core';

import { useInvalidateMods } from '../../mods.queries';

import { validateLocalModForm } from './add-mod.utils';

export function useLocalModForm({
  serverId,
  loadTarget,
  onClose,
  discardGuardSlot,
}: {
  serverId: string;
  loadTarget: ModLoadTarget;
  onClose: () => void;
  discardGuardSlot: RefObject<DiscardGuard | null>;
}) {
  const invalidateMods = useInvalidateMods(serverId);
  const inFlightRef = useRef(false);
  const [name, setName] = useState('');
  const [folderName, setFolderName] = useState('');

  const addLocalMutation = useMutation({
    mutationFn: (dto: AddServerModDto) => apiClient.mods.add(serverId, dto),
    onSuccess: created => {
      invalidateMods();
      notifySuccess('MOD_ADDED', { name: created.name });
      onClose();
    },
    onError: (err: Error) => {
      if (!reportServerErrors(err)) notifyApiError(err, i18n.t('mods.addMod.local.failed'));
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const {
    registerForm,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    confirmDiscard,
  } = useEditableForm({
    values: { name, folderName },
    baseline: null,
    validate: validateLocalModForm,
    isPending: addLocalMutation.isPending,
  });

  usePublishDiscardGuard(discardGuardSlot, confirmDiscard);

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    addLocalMutation.mutate({
      sourceType: MOD_SOURCE_TYPE.LOCAL,
      name: name.trim(),
      folderName: folderName.trim(),
      loadTarget,
      enabled: true,
    });
  };

  return {
    name,
    setName,
    folderName,
    setFolderName,
    fieldErrors,
    registerForm,
    isPending: addLocalMutation.isPending,
    handleSubmit: (e: React.SubmitEvent) => handleSubmit(e, submitValidForm),
    confirmDiscard,
  };
}
