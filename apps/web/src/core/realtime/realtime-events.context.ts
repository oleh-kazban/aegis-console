import { createContext, useContext, useEffect, useRef } from 'react';

export type RealtimeEventListener = (data: unknown) => void;
export type RealtimeSubscribe = (event: string, listener: RealtimeEventListener) => () => void;

/** Default is a no-op, so components rendered outside the shell still work. */
export const RealtimeEventsContext = createContext<RealtimeSubscribe>(() => () => undefined);

/**
 * Listens to one event on the shell's single SSE stream. Only events in the provider's
 * subscribed set are delivered; any other name is never called.
 */
export function useRealtimeEvent(event: string, listener: RealtimeEventListener): void {
  const subscribe = useContext(RealtimeEventsContext);
  const listenerRef = useRef(listener);
  useEffect(() => {
    listenerRef.current = listener;
  });
  useEffect(() => subscribe(event, data => listenerRef.current(data)), [subscribe, event]);
}
