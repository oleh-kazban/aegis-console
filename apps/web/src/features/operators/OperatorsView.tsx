import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { OperatorDto } from '@aegis/api-contracts';
import {
  Button,
  Card,
  Confirmation,
  DotsFloatingMenu,
  Notice,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
} from '@aegis/ui';
import { PageContainer } from '@aegis/web/components';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { CreateOperatorModal } from './CreateOperatorModal';
import { operatorsQueryKeys, useInvalidateOperators } from './operators.queries';
import { OperatorSessionsModal } from './OperatorSessionsModal';
import { TemporaryPasswordModal } from './TemporaryPasswordModal';

const COLUMNS = 6;

const ACTIONS = {
  disable: {
    request: (id: string) => apiClient.operators.setDisabled(id, { disabled: true }),
    toast: 'OPERATOR_DISABLED',
  },
  enable: {
    request: (id: string) => apiClient.operators.setDisabled(id, { disabled: false }),
    toast: 'OPERATOR_ENABLED',
  },
  revoke: {
    request: (id: string) => apiClient.operators.revokeSessions(id),
    toast: 'OPERATOR_SESSIONS_REVOKED',
  },
  delete: {
    request: (id: string) => apiClient.operators.remove(id),
    toast: 'OPERATOR_DELETED',
  },
} as const;

type ActionKind = keyof typeof ACTIONS;
type ConfirmKind = 'disable' | 'reset' | 'revoke' | 'delete';

interface Target<K> {
  kind: K;
  operator: OperatorDto;
}

export function OperatorsView() {
  const { t, i18n } = useTranslation();
  const invalidate = useInvalidateOperators();

  const [createOpen, setCreateOpen] = useState(false);
  const [confirm, setConfirm] = useState<Target<ConfirmKind> | null>(null);
  const [sessionsFor, setSessionsFor] = useState<OperatorDto | null>(null);
  const [secret, setSecret] = useState<{ username: string; password: string } | null>(null);

  const createRef = useRef<HTMLButtonElement | null>(null);
  const menuRefs = useRef(new Map<string, HTMLButtonElement>());
  /** The account whose row menu started the last action. */
  const targetRef = useRef<string | null>(null);

  const operators = useQuery({
    queryKey: operatorsQueryKeys.list(),
    queryFn: () => apiClient.operators.list(),
    // The notice below is the error text.
    meta: { suppressErrorToast: true },
  });

  const action = useMutation({
    mutationFn: async ({ kind, operator }: Target<ActionKind>) => {
      await ACTIONS[kind].request(operator.id);
    },
    onSuccess: (_data, { kind, operator }) => {
      notifySuccess(ACTIONS[kind].toast, { username: operator.username });
    },
    onError: error => notifyApiError(error, t('operators.actionFailed')),
    onSettled: invalidate,
  });

  const reset = useMutation({
    mutationFn: (operator: OperatorDto) => apiClient.operators.resetPassword(operator.id),
    // The response holds a password, so it must not stay in the mutation cache.
    gcTime: 0,
    onSuccess: ({ operator }) => {
      notifySuccess('OPERATOR_PASSWORD_RESET', { username: operator.username });
    },
    onError: error => notifyApiError(error, t('operators.actionFailed')),
    onSettled: invalidate,
  });

  // Once the user acts on the page itself, a later refetch must not pull focus back to the row.
  useEffect(() => {
    if (confirm || sessionsFor || secret) return;
    const forget = () => {
      targetRef.current = null;
    };
    document.addEventListener('pointerdown', forget, true);
    document.addEventListener('keydown', forget, true);
    return () => {
      document.removeEventListener('pointerdown', forget, true);
      document.removeEventListener('keydown', forget, true);
    };
  }, [confirm, sessionsFor, secret]);

  // Focus falls to <body> when the row, or its menu while disabled, can no longer hold it.
  useEffect(() => {
    const target = targetRef.current;
    if (!target || confirm || sessionsFor || secret || action.isPending) return;
    if (document.activeElement !== document.body) return;
    targetRef.current = null;
    (menuRefs.current.get(target) ?? createRef.current)?.focus();
  }, [confirm, sessionsFor, secret, action.isPending, operators.data]);

  const rows = operators.data?.operators ?? [];
  const hasAdmins = rows.some(row => row.role === 'admin');
  const formatDate = (value: string) => new Date(value).toLocaleString(i18n.language);
  const closeSessions = useCallback(() => setSessionsFor(null), []);

  const runConfirmed = ({ kind, operator }: Target<ConfirmKind>) => {
    const onSettled = () => setConfirm(null);
    if (kind === 'reset') {
      reset.mutate(operator, {
        onSuccess: data =>
          setSecret({ username: data.operator.username, password: data.temporaryPassword }),
        onSettled,
      });
      return;
    }
    action.mutate({ kind, operator }, { onSettled });
  };

  const menuOptions = (operator: OperatorDto) => [
    {
      id: 'sessions',
      label: t('operators.menu.sessions'),
      onSelect: () => {
        targetRef.current = operator.id;
        setSessionsFor(operator);
      },
    },
    operator.disabled
      ? {
          id: 'enable',
          label: t('operators.menu.enable'),
          onSelect: () => {
            targetRef.current = operator.id;
            action.mutate({ kind: 'enable', operator });
          },
        }
      : {
          id: 'disable',
          label: t('operators.menu.disable'),
          onSelect: () => {
            targetRef.current = operator.id;
            setConfirm({ kind: 'disable', operator });
          },
        },
    {
      id: 'reset',
      label: t('operators.menu.resetPassword'),
      onSelect: () => {
        targetRef.current = operator.id;
        setConfirm({ kind: 'reset', operator });
      },
    },
    {
      id: 'revoke',
      label: t('operators.menu.revokeSessions'),
      onSelect: () => {
        targetRef.current = operator.id;
        setConfirm({ kind: 'revoke', operator });
      },
    },
    {
      id: 'delete',
      label: t('operators.menu.delete'),
      destructive: true,
      onSelect: () => {
        targetRef.current = operator.id;
        setConfirm({ kind: 'delete', operator });
      },
    },
  ];

  const renderConfirmation = ({ kind, operator }: Target<ConfirmKind>) => {
    const { username } = operator;
    const description = t(`operators.confirm.${kind}.description`);
    return (
      <Confirmation
        variant={kind === 'delete' ? 'danger' : 'warning'}
        title={t(`operators.confirm.${kind}.title`, { username })}
        description={
          kind === 'reset' && operator.disabled
            ? `${description} ${t('operators.confirm.reset.staysDisabled')}`
            : description
        }
        confirmLabel={t(`operators.confirm.${kind}.confirm`)}
        cancelLabel={t('common.actions.cancel')}
        isLoading={action.isPending || reset.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => runConfirmed({ kind, operator })}
      />
    );
  };

  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('operators.view.title')}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            {t('operators.view.subtitle')}
          </p>
        </div>

        <Card
          actions={
            <Button
              ref={createRef}
              variant="primary"
              leftIcon={UserPlus}
              onClick={() => setCreateOpen(true)}
            >
              {t('operators.create')}
            </Button>
          }
        >
          {operators.isError ? (
            <Notice variant="danger" title={t('operators.loadFailed')}>
              <Button variant="secondary" onClick={() => void operators.refetch()}>
                {t('operators.retry')}
              </Button>
            </Notice>
          ) : (
            <>
              <Table
                density="compact"
                className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2"
                aria-label={t('shell.nav.settingsOperators')}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('operators.columns.username')}</TableHead>
                    <TableHead>{t('operators.columns.role')}</TableHead>
                    <TableHead>{t('operators.columns.status')}</TableHead>
                    <TableHead>{t('operators.columns.created')}</TableHead>
                    <TableHead>{t('operators.columns.lastSignIn')}</TableHead>
                    <TableHead align="right">
                      <span className="sr-only">{t('operators.columns.actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody isLoading={operators.isLoading} loadingColumns={COLUMNS}>
                  {rows.map(operator => (
                    <TableRow key={operator.id}>
                      <TableCell>
                        <span className="block whitespace-nowrap">{operator.username}</span>
                        {operator.displayName && (
                          <span className="block text-xs text-[var(--color-text-muted)]">
                            {operator.displayName}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{t(`shell.userProfile.roles.${operator.role}`)}</TableCell>
                      <TableCell>
                        <span className="flex flex-wrap gap-1.5">
                          {operator.disabled && (
                            <Tag variant="subtle">{t('operators.status.disabled')}</Tag>
                          )}
                          {operator.mustChangePassword && (
                            <Tag variant="subtle" color="warning">
                              {t('operators.status.temporary')}
                            </Tag>
                          )}
                          {!operator.disabled && !operator.mustChangePassword && (
                            <Tag variant="subtle" color="success">
                              {t('operators.status.active')}
                            </Tag>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatDate(operator.createdAt)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {operator.lastLoginAt
                          ? formatDate(operator.lastLoginAt)
                          : t('operators.never')}
                      </TableCell>
                      <TableCell align="right">
                        {operator.role === 'admin' && (
                          <DotsFloatingMenu
                            ref={element => {
                              if (element) menuRefs.current.set(operator.id, element);
                              else menuRefs.current.delete(operator.id);
                            }}
                            ariaLabel={t('operators.actionsFor', { username: operator.username })}
                            disabled={
                              action.isPending &&
                              action.variables?.kind === 'enable' &&
                              action.variables.operator.id === operator.id
                            }
                            options={menuOptions(operator)}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {operators.data && !hasAdmins && (
                <p className="py-4 text-center text-sm text-[var(--color-text-muted)]">
                  {t('operators.empty')}
                </p>
              )}
            </>
          )}
        </Card>
      </div>

      {createOpen && (
        <CreateOperatorModal
          onClose={() => setCreateOpen(false)}
          onCreated={({ operator, temporaryPassword }) => {
            setCreateOpen(false);
            setSecret({ username: operator.username, password: temporaryPassword });
          }}
        />
      )}
      {secret && (
        <TemporaryPasswordModal
          username={secret.username}
          password={secret.password}
          onClose={() => {
            setSecret(null);
            reset.reset();
          }}
        />
      )}
      {sessionsFor && <OperatorSessionsModal operator={sessionsFor} onClose={closeSessions} />}
      {confirm && renderConfirmation(confirm)}
    </PageContainer>
  );
}
