import { useState } from 'react';

import { useMutation } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { ModImportMode, ModPresetDto } from '@aegis/api-contracts';
import { extractApiFieldErrors, i18n, notifyApiError, resolveFieldErrors } from '@aegis/web/core';

import { useInvalidateMods } from '../../mods.queries';

import { notifyImportSuccess } from './import-preset.utils';

export function useImportPreset({
  serverId,
  onImported,
}: {
  serverId: string;
  onImported: () => void;
}) {
  const invalidateMods = useInvalidateMods(serverId);
  const [apiFieldErrors, setApiFieldErrors] = useState<Record<string, string>>({});

  const mutation = useMutation({
    mutationFn: async ({ preset, mode }: { preset: ModPresetDto; mode: ModImportMode }) =>
      apiClient.mods.importPreset(serverId, { preset, mode }),
    onSuccess: (data, { preset, mode }) => {
      invalidateMods();
      notifyImportSuccess(data, preset, mode);
      onImported();
    },
    onError: err => {
      const fieldErrors = resolveFieldErrors(extractApiFieldErrors(err));
      setApiFieldErrors(fieldErrors);
      // Field errors are shown inline, so the toast is only for failures the form cannot show.
      if (Object.keys(fieldErrors).length === 0) {
        notifyApiError(err, i18n.t('mods.import.failed'));
      }
    },
  });

  return {
    importPreset: mutation.mutate,
    isPending: mutation.isPending,
    apiFieldErrors,
    clearApiFieldErrors: () => setApiFieldErrors({}),
  };
}
