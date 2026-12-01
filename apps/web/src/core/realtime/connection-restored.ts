import type { QueryClient } from '@tanstack/react-query';

import { notifySuccess, resetConnectionOutage } from '../notifications';

import type { RealtimeState } from './realtime-connection';

export interface RealtimeStateChange {
  previous: RealtimeState;
  next: RealtimeState;
  queryClient: QueryClient;
  notifyRestored?: () => void;
  outage?: { reset(): void };
}

/** On reconnecting -> open: clear the outage gate, say so once, and retry failed visible queries. */
export function applyRealtimeStateChange({
  previous,
  next,
  queryClient,
  notifyRestored = () => void notifySuccess('CONNECTION_RESTORED'),
  outage = { reset: resetConnectionOutage },
}: RealtimeStateChange): void {
  if (previous !== 'reconnecting' || next !== 'open') return;
  outage.reset();
  notifyRestored();
  void queryClient.refetchQueries({
    type: 'active',
    predicate: query => query.state.status === 'error',
  });
}
