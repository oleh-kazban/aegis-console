import { type ReactNode, useEffect, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import {
  SERVER_RESTART_FAILED_EVENT,
  SERVER_STATUS_CHANGED_EVENT,
  SERVER_STOP_FAILED_EVENT,
} from '@aegis/api-contracts';

import { applyRealtimeStateChange } from './connection-restored';
import { RealtimeStateContext } from './realtime.context';
import {
  type EventSourceLike,
  RealtimeConnection,
  type RealtimeState,
} from './realtime-connection';
import { applyServerRestartFailed } from './server-restart-failed.realtime';
import { applyServerStatusChanged } from './server-status.realtime';
import { applyServerStopFailed } from './server-stop-failed.realtime';
import { requestSseTicket } from './sse-ticket';

export interface RealtimeProviderProps {
  children: ReactNode;
  /** Test seam; defaults to the browser EventSource. */
  createEventSource?: (url: string) => EventSourceLike;
}

/**
 * Opens the tab's single SSE subscription for the signed-in shell and routes events into the
 * query cache (DSM-00173). Mounted in AuthedLayout, so signing out unmounts it and closes the
 * connection. Background events never toast.
 */
export function RealtimeProvider({ children, createEventSource }: RealtimeProviderProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<RealtimeState>('closed');

  useEffect(() => {
    let previous: RealtimeState = 'closed';
    const handlers: Record<string, (data: unknown) => void> = {
      [SERVER_STATUS_CHANGED_EVENT]: data => applyServerStatusChanged(queryClient, data),
      [SERVER_STOP_FAILED_EVENT]: data => applyServerStopFailed(queryClient, data),
      [SERVER_RESTART_FAILED_EVENT]: data => applyServerRestartFailed(queryClient, data),
    };
    const connection = new RealtimeConnection({
      getTicket: requestSseTicket,
      events: Object.keys(handlers),
      onEvent: (event, data) => handlers[event]?.(data),
      onStateChange: next => {
        applyRealtimeStateChange({ previous, next, queryClient });
        previous = next;
        setState(next);
      },
      createEventSource,
    });
    connection.start();
    return () => connection.stop();
  }, [queryClient, createEventSource]);

  return <RealtimeStateContext.Provider value={state}>{children}</RealtimeStateContext.Provider>;
}
