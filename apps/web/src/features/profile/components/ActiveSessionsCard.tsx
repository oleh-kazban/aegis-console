import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useNavigate, useRouter } from '@tanstack/react-router';
import { Laptop, LogOut, Smartphone } from 'lucide-react';

import type { SessionDto } from '@aegis/api-contracts';
import { Button, Card, Confirmation, Loader, Tag } from '@aegis/ui';
import { i18n, notifyApiError, notifySuccess } from '@aegis/web/core';

import { useRevokeOtherSessionsMutation, useRevokeSessionMutation } from '../api/profile.mutations';
import { useSessionsQuery } from '../api/profile.queries';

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

export function ActiveSessionsCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const navigate = useNavigate();
  const { data, isLoading } = useSessionsQuery();
  const revokeSessionMutation = useRevokeSessionMutation();
  const revokeOtherSessionsMutation = useRevokeOtherSessionsMutation();
  const revokeSingleInFlightRef = useRef(false);
  const revokeBulkInFlightRef = useRef(false);

  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [confirmCurrentId, setConfirmCurrentId] = useState<string | null>(null);

  const sessions = data?.sessions ?? [];
  const otherSessionsCount = sessions.filter(s => !s.isCurrent).length;

  const handleRevokeSingle = (session: SessionDto) => {
    if (session.isCurrent) {
      setConfirmCurrentId(session.id);
      return;
    }
    if (revokeSessionMutation.isPending || revokeSingleInFlightRef.current) return;

    revokeSingleInFlightRef.current = true;
    revokeSessionMutation.mutate(
      { id: session.id, isCurrent: false },
      {
        onSuccess: () => {
          notifySuccess('SESSION_REVOKED');
        },
        onError: (err: unknown) => {
          notifyApiError(err, t('profile.sessions.revokeFailed'));
        },
        onSettled: () => {
          revokeSingleInFlightRef.current = false;
        },
      },
    );
  };

  const handleConfirmCurrentRevoke = () => {
    if (!confirmCurrentId || revokeSessionMutation.isPending || revokeSingleInFlightRef.current) {
      return;
    }
    revokeSingleInFlightRef.current = true;
    revokeSessionMutation.mutate(
      { id: confirmCurrentId, isCurrent: true },
      {
        onSuccess: async () => {
          setConfirmCurrentId(null);
          notifySuccess('CURRENT_SESSION_REVOKED');
          await router.invalidate();
          // The session is gone server-side; no form can be saved anymore (DSM-00138).
          await navigate({ to: '/sign-in', ignoreBlocker: true });
        },
        onError: (err: unknown) => {
          notifyApiError(err, t('profile.sessions.signOutFailed'));
        },
        onSettled: () => {
          revokeSingleInFlightRef.current = false;
        },
      },
    );
  };

  const handleConfirmBulk = () => {
    if (revokeOtherSessionsMutation.isPending || revokeBulkInFlightRef.current) return;
    revokeBulkInFlightRef.current = true;
    revokeOtherSessionsMutation.mutate(undefined, {
      onSuccess: res => {
        setConfirmBulkOpen(false);
        notifySuccess('OTHER_SESSIONS_REVOKED', { count: res.revokedCount });
      },
      onError: (err: unknown) => {
        notifyApiError(err, t('profile.sessions.bulkFailed'));
      },
      onSettled: () => {
        revokeBulkInFlightRef.current = false;
      },
    });
  };

  const renderContent = () => {
    if (isLoading) {
      return (
        <div className="py-8 flex justify-center">
          <Loader size="md" className="text-[var(--color-primary)]" />
        </div>
      );
    }

    if (sessions.length === 0) {
      return (
        <div className="text-center py-6 text-sm text-[var(--color-text-muted)]">
          {t('profile.sessions.empty')}
        </div>
      );
    }

    return (
      <div className="divide-y divide-[var(--color-border-subtle)]">
        {sessions.map(session => {
          const isMobile =
            session.deviceSummary.includes('iOS') || session.deviceSummary.includes('Android');
          const DeviceIcon = isMobile ? Smartphone : Laptop;

          return (
            <div
              key={session.id}
              className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] text-[var(--color-text-main)] shrink-0">
                  <DeviceIcon className="w-5 h-5" />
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
                    <span className="font-mono">{session.ipAddress || '127.0.0.1'}</span>
                    <span>•</span>
                    <span>{formatRelativeTime(session.lastActiveAt)}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center shrink-0">
                <Button
                  variant={session.isCurrent ? 'ghost' : 'secondary'}
                  onClick={() => handleRevokeSingle(session)}
                  isLoading={
                    revokeSessionMutation.isPending &&
                    revokeSessionMutation.variables?.id === session.id
                  }
                  leftIcon={LogOut}
                >
                  {session.isCurrent
                    ? t('profile.sessions.signOut')
                    : t('profile.sessions.terminate')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <Card
        title={t('profile.sessions.title')}
        subtitle={t('profile.sessions.subtitle')}
        actions={
          otherSessionsCount > 0 ? (
            <Button
              variant="secondary"
              onClick={() => setConfirmBulkOpen(true)}
              disabled={revokeOtherSessionsMutation.isPending}
              leftIcon={LogOut}
            >
              {t('profile.sessions.terminateOthers', { count: otherSessionsCount })}
            </Button>
          ) : undefined
        }
      >
        {renderContent()}
      </Card>

      {/* Confirmation Dialog for Bulk Revocation */}
      {confirmBulkOpen && (
        <Confirmation
          title={t('profile.sessions.bulkConfirm.title')}
          description={t('profile.sessions.bulkConfirm.description', {
            count: otherSessionsCount,
          })}
          variant="danger"
          confirmLabel={t('profile.sessions.bulkConfirm.confirm')}
          cancelLabel={t('profile.sessions.bulkConfirm.cancel')}
          isLoading={revokeOtherSessionsMutation.isPending}
          onConfirm={handleConfirmBulk}
          onCancel={() => setConfirmBulkOpen(false)}
        />
      )}

      {/* Confirmation Dialog for Terminating Current Session */}
      {confirmCurrentId && (
        <Confirmation
          title={t('profile.sessions.currentConfirm.title')}
          description={t('profile.sessions.currentConfirm.description')}
          variant="warning"
          confirmLabel={t('profile.sessions.currentConfirm.confirm')}
          cancelLabel={t('common.actions.cancel')}
          isLoading={revokeSessionMutation.isPending}
          onConfirm={handleConfirmCurrentRevoke}
          onCancel={() => setConfirmCurrentId(null)}
        />
      )}
    </>
  );
}
