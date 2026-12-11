import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';

import { SERVER_STATUS, type ServerSummaryDto } from '@aegis/api-contracts';
import { KpiCard } from '@aegis/ui';
import { serverQueries } from '@aegis/web/core';

/**
 * Players now / maximum, from the game server's own query answer (DSM-00186). Shows why there
 * is no number when the server does not answer, instead of an error.
 */
export function PlayersKpiCard({ server }: { server: ServerSummaryDto }) {
  const { t } = useTranslation();
  const isRunning = server.status === SERVER_STATUS.RUNNING;
  const { data, isPending, isError } = useQuery(
    serverQueries.query(server.id, { enabled: isRunning }),
  );

  const label = t('dashboard.players.label');
  const icon = <Users aria-hidden="true" className="w-4 h-4" />;

  if (isRunning && data?.available) {
    return (
      <KpiCard label={label} icon={icon} value={`${data.info.players} / ${data.info.maxPlayers}`} />
    );
  }
  if (isRunning && isPending) {
    return (
      <KpiCard label={label} icon={icon} isLoading aria-label={t('dashboard.players.loading')} />
    );
  }

  let reason = t('dashboard.players.unavailable.not-running');
  if (server.status === SERVER_STATUS.STARTING) {
    reason = t('dashboard.players.starting');
  } else if (isRunning && data && !data.available) {
    reason = t(`dashboard.players.unavailable.${data.reason}`);
  } else if (isRunning && isError) {
    reason = t('dashboard.players.unavailable.unreachable');
  }
  return <KpiCard label={label} icon={icon} value="—" delta={reason} trend="neutral" />;
}
