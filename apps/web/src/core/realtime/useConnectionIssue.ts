import { useEffect, useState } from 'react';

import { useRealtimeState } from './realtime.context';
import type { RealtimeState } from './realtime-connection';

export const CONNECTION_INDICATOR_DELAY_MS = 2000;

export type ConnectionIssue = 'reconnecting' | 'lost';

const ISSUE_BY_STATE: Record<RealtimeState, ConnectionIssue | null> = {
  connecting: null,
  open: null,
  reconnecting: 'reconnecting',
  closed: 'lost',
};

/** The realtime problem to show, only after it has lasted `delayMs`; null while fine. */
export function useConnectionIssue(
  delayMs = CONNECTION_INDICATOR_DELAY_MS,
): ConnectionIssue | null {
  const state = useRealtimeState();
  const issue = ISSUE_BY_STATE[state];
  const [shown, setShown] = useState<ConnectionIssue | null>(null);

  useEffect(() => {
    if (issue === null) return;
    const timer = setTimeout(() => setShown(issue), delayMs);
    return () => {
      clearTimeout(timer);
      setShown(null);
    };
  }, [issue, delayMs]);

  return issue === null ? null : shown;
}
