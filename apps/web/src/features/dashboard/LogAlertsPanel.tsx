import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { CheckCircle2, ExternalLink, Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { ServerLogAlertDto, ServerLogKind, ServerSummaryDto } from '@aegis/api-contracts';
import { Button, StatusTag, Tag } from '@aegis/ui';
import { notifyApiError, notifySuccess, serverQueries } from '@aegis/web/core';

export interface LogAlertsPanelProps {
  server: ServerSummaryDto;
}

const MAX_VISIBLE_ALERTS = 5;

const KIND_ROUTES: Record<
  ServerLogKind,
  '/logs/rpt' | '/logs/adm' | '/logs/script' | '/logs/crash'
> = {
  rpt: '/logs/rpt',
  adm: '/logs/adm',
  script: '/logs/script',
  crash: '/logs/crash',
};

function AlertRow({
  alert,
  onInspect,
}: {
  alert: ServerLogAlertDto;
  onInspect: (kind: ServerLogKind, file: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: 'medium' }).format(
    new Date(alert.at),
  );

  let headline = t('logs.diagnostics.title');
  if (alert.alertKind === 'error_storm') {
    headline = t('logs.alerts.stormLabel', { count: alert.count });
  } else if (alert.diagnosticCode) {
    headline = t(`logs.diagnostics.codes.${alert.diagnosticCode}`);
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <Tag color={alert.severity === 'error' ? 'danger' : 'warning'}>
            {t(`logs.tabs.${alert.kind}`)}
          </Tag>
          <span className="font-medium text-[var(--color-text-main)]">{headline}</span>
          <span className="font-mono text-[var(--color-text-muted)]">{time}</span>
        </div>
        <p className="truncate font-mono text-[var(--color-text-muted)]">{alert.message}</p>
      </div>
      <Button
        type="button"
        variant="ghost"
        leftIcon={ExternalLink}
        onClick={() => onInspect(alert.kind, alert.file)}
      >
        {t('logs.diagnostics.inspect')}
      </Button>
    </li>
  );
}

export function LogAlertsPanel({ server }: LogAlertsPanelProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const alertsQuery = useQuery(serverQueries.logAlerts(server.id));
  const clearMutation = useMutation({
    mutationFn: () => apiClient.servers.clearLogAlerts(server.id),
    onSuccess: data => {
      queryClient.setQueryData(serverQueries.logAlerts(server.id).queryKey, data);
      notifySuccess('LOG_ALERTS_CLEARED');
    },
    onError: error => notifyApiError(error),
  });

  const alerts = alertsQuery.data?.alerts ?? [];
  const visibleAlerts = alerts.slice(0, MAX_VISIBLE_ALERTS);
  const hasErrors = alerts.some(alert => alert.severity === 'error');

  const openLogs = (kind: ServerLogKind, file?: string) => {
    void navigate({
      to: KIND_ROUTES[kind],
      search: {
        serverId: server.id,
        ...(file ? { file } : {}),
      },
    });
  };

  let statusTag = <StatusTag status="online" label={t('logs.alerts.healthy')} />;
  if (hasErrors) {
    statusTag = (
      <StatusTag status="offline" label={t('logs.summary.errors', { count: alerts.length })} />
    );
  } else if (alerts.length > 0) {
    statusTag = (
      <StatusTag status="warning" label={t('logs.summary.warnings', { count: alerts.length })} />
    );
  }

  return (
    <section
      aria-label={t('logs.alerts.panelTitle')}
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--color-text-main)]">
            {t('logs.alerts.panelTitle')}
          </h2>
          {statusTag}
        </div>
        <div className="flex items-center gap-2">
          {alerts.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              leftIcon={Trash2}
              onClick={() => clearMutation.mutate()}
              isLoading={clearMutation.isPending}
            >
              {t('logs.alerts.clearAll')}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            leftIcon={ExternalLink}
            onClick={() => openLogs('rpt')}
          >
            {t('logs.alerts.inspect')}
          </Button>
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="mt-3 flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-status-success)]" />
          <span>{t('logs.alerts.healthyDescription')}</span>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--color-border)] overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          {visibleAlerts.map(alert => (
            <AlertRow key={alert.id} alert={alert} onInspect={openLogs} />
          ))}
        </ul>
      )}
    </section>
  );
}
