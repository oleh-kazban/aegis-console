import { RefreshCw, WifiOff } from 'lucide-react';

import { useConnectionIssue } from '@aegis/web/core';

const ISSUES = {
  reconnecting: {
    text: 'Reconnecting…',
    Icon: RefreshCw,
    iconClass: 'animate-spin motion-reduce:animate-none',
    tone: 'border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-light)] text-[var(--color-status-warning)]',
  },
  lost: {
    text: 'Connection lost',
    Icon: WifiOff,
    iconClass: '',
    tone: 'border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)] text-[var(--color-status-danger)]',
  },
} as const;

/** Header pill for the realtime connection; the live region stays mounted so changes are announced. */
export function ConnectionStatus() {
  const issue = useConnectionIssue();
  const view = issue ? ISSUES[issue] : null;

  return (
    <div role="status" aria-live="polite" className="shrink-0 empty:-mr-1.5">
      {view ? (
        <div
          title={view.text}
          className={`flex h-9 items-center gap-2 rounded-lg border px-2 sm:px-3 text-xs font-medium ${view.tone}`}
        >
          <view.Icon className={`h-4 w-4 ${view.iconClass}`} aria-hidden="true" />
          <span className="max-sm:sr-only">{view.text}</span>
        </div>
      ) : null}
    </div>
  );
}
