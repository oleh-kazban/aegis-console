import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Laptop } from 'lucide-react';

import { apiClient, ApiError } from '@aegis/api-client';
import type { OperatorDto, SessionDto } from '@aegis/api-contracts';
import { Button, Loader, Modal, Notice } from '@aegis/ui';
import { SessionList } from '@aegis/web/components';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { operatorsQueryKeys, useInvalidateOperators } from './operators.queries';

const isAccountGone = (error: unknown) =>
  error instanceof ApiError && error.errorCode === 'OPERATOR_NOT_FOUND';

export function OperatorSessionsModal({
  operator,
  onClose,
}: {
  operator: OperatorDto;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const invalidate = useInvalidateOperators();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const terminatedRef = useRef<{ id: string; index: number } | null>(null);
  const inFlightRef = useRef(false);
  const goneRef = useRef(false);

  const query = useQuery({
    queryKey: operatorsQueryKeys.sessions(operator.id),
    queryFn: () => apiClient.operators.listSessions(operator.id),
    staleTime: 0,
    gcTime: 0,
    // The notice below is the error text.
    meta: { suppressErrorToast: true },
  });
  const sessions = query.data?.sessions ?? [];

  const terminate = useMutation({
    mutationFn: (sessionId: string) => apiClient.operators.revokeSession(operator.id, sessionId),
    onSuccess: () => notifySuccess('SESSION_REVOKED'),
    onError: error => {
      // A missing account is reported once, when the refetch below fails.
      if (!isAccountGone(error)) notifyApiError(error, t('profile.sessions.revokeFailed'));
    },
    onSettled: () => {
      inFlightRef.current = false;
      return invalidate();
    },
  });

  useEffect(() => {
    if (!isAccountGone(query.error) || goneRef.current) return;
    goneRef.current = true;
    notifyApiError(query.error, t('operators.sessions.loadFailed'));
    void invalidate();
    onClose();
  }, [query.error, invalidate, onClose, t]);

  // The focused row is gone: move to the next one, the previous one, or Close.
  useEffect(() => {
    const terminated = terminatedRef.current;
    if (!terminated || query.data?.sessions.some(s => s.id === terminated.id)) return;
    terminatedRef.current = null;
    const buttons = listRef.current?.querySelectorAll('button');
    (buttons?.[terminated.index] ?? buttons?.[terminated.index - 1] ?? closeRef.current)?.focus();
  }, [query.data]);

  const handleTerminate = (session: SessionDto) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    terminatedRef.current = { id: session.id, index: sessions.indexOf(session) };
    terminate.mutate(session.id);
  };

  const renderContent = () => {
    if (query.isLoading) {
      return (
        <div className="py-8 flex justify-center">
          <Loader size="md" className="text-[var(--color-primary)]" />
        </div>
      );
    }
    if (query.isError) {
      return (
        <Notice variant="danger" title={t('operators.sessions.loadFailed')}>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {t('operators.retry')}
          </Button>
        </Notice>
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
        onTerminate={handleTerminate}
        pendingId={terminate.isPending ? terminate.variables : undefined}
      />
    );
  };

  return (
    <Modal
      title={t('operators.sessions.title', { username: operator.username })}
      icon={<Laptop className="w-5 h-5 text-[var(--color-primary)]" aria-hidden="true" />}
      size="md"
      onClose={onClose}
      initialFocusRef={closeRef}
      footer={
        <Button ref={closeRef} variant="secondary" onClick={onClose}>
          {t('common.actions.close')}
        </Button>
      }
    >
      <div ref={listRef}>{renderContent()}</div>
    </Modal>
  );
}
