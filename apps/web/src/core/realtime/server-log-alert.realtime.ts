import type { QueryClient } from '@tanstack/react-query';

import {
  type ServerLogAlertDto,
  serverLogAlertSchema,
  type ServerLogAlertsResponseDto,
} from '@aegis/api-contracts';

import { i18n } from '../i18n';
import { notifyBackground } from '../notifications/notify';
import { serverQueries } from '../server/server.queries';

const MAX_CACHED_ALERTS = 50;

function buildAlertTitle(alert: ServerLogAlertDto): string {
  if (alert.alertKind === 'error_storm') {
    return i18n.t('logs.alerts.stormTitle', {
      server: alert.serverName,
      count: alert.count,
    });
  }
  const label = alert.diagnosticCode
    ? i18n.t(`logs.diagnostics.codes.${alert.diagnosticCode}`)
    : i18n.t('logs.diagnostics.title');
  return i18n.t('logs.alerts.diagnosticTitle', {
    server: alert.serverName,
    label,
  });
}

/**
 * Applies `server.log.alert` (Tier 3): prepends the new alert into the per-server query cache
 * (bounded to 50) and adds a notification to the Header bell without toasting (DSM-00173).
 */
export function applyServerLogAlert(queryClient: QueryClient, data: unknown): void {
  const parsed = serverLogAlertSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }
  const alert = parsed.data;
  const queryKey = serverQueries.logAlerts(alert.serverId).queryKey;

  queryClient.setQueryData<ServerLogAlertsResponseDto>(queryKey, prev => {
    const existing = prev?.alerts ?? [];
    if (existing.some(item => item.id === alert.id)) {
      return prev ?? { alerts: existing };
    }
    return {
      alerts: [alert, ...existing].slice(0, MAX_CACHED_ALERTS),
    };
  });

  const kindLabel = i18n.t(`logs.tabs.${alert.kind}`);
  notifyBackground({
    id: `server.log.alert:${alert.id}`,
    title: buildAlertTitle(alert),
    description: i18n.t('logs.alerts.description', {
      kind: kindLabel,
      message: alert.message,
    }),
    severity: alert.severity === 'error' ? 'danger' : 'warning',
  });
}
