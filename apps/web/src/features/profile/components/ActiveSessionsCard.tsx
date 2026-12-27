import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useNavigate, useRouter } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';

import type { SessionDto } from '@aegis/api-contracts';
import { Button, Card, Confirmation, Loader } from '@aegis/ui';
import { SessionList } from '@aegis/web/components';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { useRevokeOtherSessionsMutation, useRevokeSessionMutation } from '../api/profile.mutations';
import { useSessionsQuery } from '../api/profile.queries';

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
      <SessionList
        sessions={sessions}
        onTerminate={handleRevokeSingle}
        pendingId={
          revokeSessionMutation.isPending ? revokeSessionMutation.variables?.id : undefined
        }
      />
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
