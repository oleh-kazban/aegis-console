import { useRef, useState } from 'react';

import { useMutation } from '@tanstack/react-query';

import { apiClient, ApiError } from '@aegis/api-client';
import type {
  AddServerModDto,
  BatchAddServerModsDto,
  ModLoadTarget,
  WorkshopLookupResponseDto,
} from '@aegis/api-contracts';
import { i18n, notifyApiError, notifySuccess } from '@aegis/web/core';

import { useInvalidateMods } from '../../mods.queries';

import { toBatchAddMods, toggleIdInSet } from './add-mod.utils';

export function useUrlLookup({
  serverId,
  installedWorkshopIds,
  loadTarget,
  onClose,
}: {
  serverId: string;
  installedWorkshopIds: Set<string>;
  loadTarget: ModLoadTarget;
  onClose: () => void;
}) {
  const invalidateMods = useInvalidateMods(serverId);
  const lookupInFlightRef = useRef(false);
  const addInFlightRef = useRef(false);
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState<string | undefined>();
  const [lookupResult, setLookupResult] = useState<WorkshopLookupResponseDto | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [markAsInstalled, setMarkAsInstalled] = useState(false);

  const lookupMutation = useMutation({
    mutationFn: (value: string) => apiClient.mods.lookupWorkshop({ input: value }),
    onSuccess: data => {
      setLookupResult(data);
      const selectable = data.items
        .filter(item => !installedWorkshopIds.has(item.workshopId))
        .map(item => item.workshopId);
      setSelectedIds(new Set(selectable));
      setInputError(undefined);
    },
    onError: (err: Error) => {
      if (err instanceof ApiError && err.errorCode === 'STEAM_WORKSHOP_INVALID_INPUT') {
        setInputError(i18n.t('mods.addMod.url.inputInvalid'));
        return;
      }
      notifyApiError(err, i18n.t('mods.addMod.url.lookupFailed'));
    },
    onSettled: () => {
      lookupInFlightRef.current = false;
    },
  });

  const addSingleMutation = useMutation({
    mutationFn: (dto: AddServerModDto) => apiClient.mods.add(serverId, dto),
    onSuccess: created => {
      invalidateMods();
      notifySuccess('MOD_ADDED', { name: created.name });
      onClose();
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.addMod.url.addFailed')),
    onSettled: () => {
      addInFlightRef.current = false;
    },
  });

  const batchAddMutation = useMutation({
    mutationFn: (dto: BatchAddServerModsDto) => apiClient.mods.batchAdd(serverId, dto),
    onSuccess: result => {
      invalidateMods();
      notifySuccess('MODS_BATCH_ADDED', {
        addedCount: result.added.length,
        skippedCount: result.skippedCount,
      });
      onClose();
    },
    onError: (err: Error) => notifyApiError(err, i18n.t('mods.addMod.url.collectionFailed')),
    onSettled: () => {
      addInFlightRef.current = false;
    },
  });

  const handleInputChange = (value: string) => {
    setInput(value);
    if (inputError) setInputError(undefined);
  };

  const handleLookup = (e: React.SubmitEvent) => {
    e.preventDefault();
    if (lookupMutation.isPending || lookupInFlightRef.current) return;
    const trimmed = input.trim();
    if (!trimmed) {
      setInputError(i18n.t('mods.addMod.url.inputRequired'));
      return;
    }
    setInputError(undefined);
    lookupInFlightRef.current = true;
    lookupMutation.mutate(trimmed);
  };

  const toggleItem = (workshopId: string) => {
    setSelectedIds(prev => toggleIdInSet(prev, workshopId));
  };

  const selectedItems =
    lookupResult?.items.filter(
      item => selectedIds.has(item.workshopId) && !installedWorkshopIds.has(item.workshopId),
    ) ?? [];

  const handleAddSelected = () => {
    if (
      selectedItems.length === 0 ||
      addSingleMutation.isPending ||
      batchAddMutation.isPending ||
      addInFlightRef.current
    ) {
      return;
    }

    addInFlightRef.current = true;
    const mods = toBatchAddMods(selectedItems, loadTarget, markAsInstalled);
    if (mods.length === 1) {
      addSingleMutation.mutate(mods[0]);
      return;
    }

    batchAddMutation.mutate({ mods });
  };

  return {
    input,
    setInput: handleInputChange,
    inputError,
    lookupResult,
    selectedIds,
    selectedItems,
    markAsInstalled,
    setMarkAsInstalled,
    isLookingUp: lookupMutation.isPending,
    isSubmitting: addSingleMutation.isPending || batchAddMutation.isPending,
    handleLookup,
    toggleItem,
    handleAddSelected,
  };
}
