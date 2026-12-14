import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { type ServerPlayerRowDto, WHITELIST_COMMENT_MAX_LENGTH } from '@aegis/api-contracts';
import { notifyApiError, notifySuccess, serverQueryKeys } from '@aegis/web/core';

/** "Add to whitelist" for a row whose ID is known: written at once, the nickname as the note. */
export function useDirectWhitelist(serverId: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set());

  const mutation = useMutation({
    mutationFn: ({ id, name }: { key: string; id: string; name: string }) =>
      apiClient.servers.addWhitelistEntries(serverId, {
        entries: [
          { id, comment: name.replace(/[\r\n]/g, ' ').slice(0, WHITELIST_COMMENT_MAX_LENGTH) },
        ],
      }),
    onMutate: ({ key }) => setBusyKeys(previous => new Set(previous).add(key)),
    onSuccess: () => {
      notifySuccess('WHITELIST_ADDED');
      void queryClient.invalidateQueries({ queryKey: serverQueryKeys.players(serverId) });
    },
    onError: error => notifyApiError(error, t('players.errors.whitelistAdd')),
    onSettled: (_data, _error, { key }) =>
      setBusyKeys(previous => new Set([...previous].filter(busy => busy !== key))),
  });

  /** `false` when the row has no ID, so the caller asks for one. */
  const add = (row: ServerPlayerRowDto): boolean => {
    const id = row.steam64 ?? row.uid;
    if (id) mutation.mutate({ key: row.key, id, name: row.name ?? '' });
    return Boolean(id);
  };

  return { add, busyKeys };
}
