import { useTranslation } from 'react-i18next';

import { Laptop, LogOut, Smartphone } from 'lucide-react';

import type { SessionDto } from '@aegis/api-contracts';
import { Button, Tag } from '@aegis/ui';
import { i18n } from '@aegis/web/core';

function formatRelativeTime(isoString: string): string {
  const diffMs = Date.now() - new Date(isoString).getTime();
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));
  if (diffSec < 60) return i18n.t('profile.sessions.activeJustNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return i18n.t('profile.sessions.activeMinutes', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return i18n.t('profile.sessions.activeHours', { count: diffHr });
  const diffDays = Math.floor(diffHr / 24);
  return i18n.t('profile.sessions.activeDays', { count: diffDays });
}

export interface SessionListProps {
  sessions: SessionDto[];
  onTerminate: (session: SessionDto) => void;
  /** The session whose termination is in flight. */
  pendingId?: string;
}

export function SessionList({ sessions, onTerminate, pendingId }: SessionListProps) {
  const { t } = useTranslation();

  return (
    <ul className="divide-y divide-[var(--color-border-subtle)]">
      {sessions.map(session => {
        const isMobile =
          session.deviceSummary.includes('iOS') || session.deviceSummary.includes('Android');
        const DeviceIcon = isMobile ? Smartphone : Laptop;
        const ip = session.ipAddress || '127.0.0.1';

        return (
          <li
            key={session.id}
            className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] text-[var(--color-text-main)] shrink-0">
                <DeviceIcon className="w-5 h-5" aria-hidden="true" />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-[var(--color-text-main)] truncate">
                    {session.deviceSummary}
                  </span>
                  {session.isCurrent && (
                    <Tag color="success" variant="solid">
                      {t('profile.sessions.current')}
                    </Tag>
                  )}
                </div>

                <div className="flex items-center gap-3 mt-1 text-xs text-[var(--color-text-muted)] flex-wrap">
                  <span className="font-mono">{ip}</span>
                  <span aria-hidden="true">•</span>
                  <span>{formatRelativeTime(session.lastActiveAt)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center shrink-0">
              <Button
                variant={session.isCurrent ? 'ghost' : 'secondary'}
                aria-label={
                  session.isCurrent
                    ? undefined
                    : t('profile.sessions.terminateLabel', { device: session.deviceSummary, ip })
                }
                onClick={() => onTerminate(session)}
                isLoading={pendingId === session.id}
                leftIcon={LogOut}
              >
                {session.isCurrent
                  ? t('profile.sessions.signOut')
                  : t('profile.sessions.terminate')}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
