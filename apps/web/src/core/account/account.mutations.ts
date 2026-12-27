import { useCallback } from 'react';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import type { ChangePasswordDto } from '@aegis/api-contracts';

/** Keys of the signed-in operator's own sessions. */
export const sessionsQueryKeys = {
  all: ['sessions'] as const,
  list: () => [...sessionsQueryKeys.all, 'list'] as const,
};

export function useInvalidateSessions() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: sessionsQueryKeys.all });
  }, [queryClient]);
}

/** Used by the profile page and the forced change. Error handling lives at the call site. */
export function useChangePasswordMutation() {
  const invalidateSessions = useInvalidateSessions();

  return useMutation({
    mutationFn: (dto: ChangePasswordDto) => apiClient.profile.changePassword(dto),
    onSuccess: () => {
      invalidateSessions();
    },
  });
}
