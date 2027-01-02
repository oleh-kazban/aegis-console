import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import {
  SERVER_AUTO_START_FAILED_EVENT,
  SERVER_LOG_ALERT_EVENT,
  SERVER_RESTART_FAILED_EVENT,
  SERVER_STATUS_CHANGED_EVENT,
  SERVER_STOP_FAILED_EVENT,
  SERVER_TELEMETRY_EVENT,
  STEAM_AUTH_CHALLENGE_EVENT,
  STEAM_AUTH_CHALLENGE_EXPIRED_EVENT,
  STEAM_AUTH_FAILED_EVENT,
  STEAM_AUTH_STATUS_EVENT,
  TASK_PROGRESS_EVENT,
} from '@aegis/api-contracts';

import { applyRealtimeStateChange } from './connection-restored';
import { RealtimeStateContext } from './realtime.context';
import {
  type EventSourceLike,
  RealtimeConnection,
  type RealtimeState,
} from './realtime-connection';
import {
  type RealtimeEventListener,
  RealtimeEventsContext,
  type RealtimeSubscribe,
} from './realtime-events.context';
import { applyServerAutoStartFailed } from './server-autostart-failed.realtime';
import { applyServerLogAlert } from './server-log-alert.realtime';
import { applyServerRestartFailed } from './server-restart-failed.realtime';
import { applyServerStatusChanged } from './server-status.realtime';
import { applyServerStopFailed } from './server-stop-failed.realtime';
import { applyServerTelemetry } from './server-telemetry.realtime';
import { requestSseTicket } from './sse-ticket';
import { applyTaskProgress } from './task-progress.realtime';

/** Events delivered only to `useRealtimeEvent` listeners (features own the handling). */
const LISTENER_ONLY_EVENTS = [
  STEAM_AUTH_CHALLENGE_EVENT,
  STEAM_AUTH_CHALLENGE_EXPIRED_EVENT,
  STEAM_AUTH_STATUS_EVENT,
  STEAM_AUTH_FAILED_EVENT,
];

export interface RealtimeProviderProps {
  children: ReactNode;
  /** Test seam; defaults to the browser EventSource. */
  createEventSource?: (url: string) => EventSourceLike;
}

/**
 * Opens the tab's single SSE subscription for the signed-in shell and routes events into the
 * query cache (DSM-00173). Mounted in AuthedLayout, so signing out unmounts it and closes the
 * connection. Background events never toast, except task end events.
 */
export function RealtimeProvider({ children, createEventSource }: RealtimeProviderProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<RealtimeState>('closed');
  const listeners = useRef(new Map<string, Set<RealtimeEventListener>>());
  const subscribe = useCallback<RealtimeSubscribe>((event, listener) => {
    const set = listeners.current.get(event) ?? new Set<RealtimeEventListener>();
    set.add(listener);
    listeners.current.set(event, set);
    return () => {
      set.delete(listener);
    };
  }, []);

  useEffect(() => {
    let previous: RealtimeState = 'closed';
    const handlers: Record<string, (data: unknown) => void> = {
      [SERVER_STATUS_CHANGED_EVENT]: data => applyServerStatusChanged(queryClient, data),
      [SERVER_STOP_FAILED_EVENT]: data => applyServerStopFailed(queryClient, data),
      [SERVER_RESTART_FAILED_EVENT]: data => applyServerRestartFailed(queryClient, data),
      [SERVER_AUTO_START_FAILED_EVENT]: data => applyServerAutoStartFailed(queryClient, data),
      [SERVER_TELEMETRY_EVENT]: data => applyServerTelemetry(queryClient, data),
      [SERVER_LOG_ALERT_EVENT]: data => applyServerLogAlert(queryClient, data),
      [TASK_PROGRESS_EVENT]: data => applyTaskProgress(queryClient, data),
    };
    const connection = new RealtimeConnection({
      getTicket: requestSseTicket,
      events: [...Object.keys(handlers), ...LISTENER_ONLY_EVENTS],
      onEvent: (event, data) => {
        handlers[event]?.(data);
        listeners.current.get(event)?.forEach(listener => listener(data));
      },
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

  return (
    <RealtimeStateContext.Provider value={state}>
      <RealtimeEventsContext.Provider value={subscribe}>{children}</RealtimeEventsContext.Provider>
    </RealtimeStateContext.Provider>
  );
}
