import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Cpu, MemoryStick } from 'lucide-react';

import {
  isServerActiveStatus,
  type ServerSummaryDto,
  type ServerTelemetrySampleDto,
} from '@aegis/api-contracts';
import { KpiCard } from '@aegis/ui';
import { serverQueries } from '@aegis/web/core';

const GIB = 1024 ** 3;
const gigabytes = (bytes: number): string => (bytes / GIB).toFixed(1);

/** The numbers of a metric over the kept samples, oldest first, for the sparkline. */
function series(
  samples: ServerTelemetrySampleDto[],
  pick: (s: ServerTelemetrySampleDto) => number | null,
) {
  const values = samples.map(pick).filter((value): value is number => value !== null);
  return values.length >= 2 ? values : undefined;
}

/**
 * Server CPU and memory, host CPU and memory from the latest telemetry sample (DSM-00185). One
 * query feeds all four cards; the server pushes new samples, so there is no polling. The host
 * cards stay live while the server is stopped; the server cards then say it is not running.
 */
export function TelemetryKpiCards({ server }: { server: ServerSummaryDto }) {
  const { t } = useTranslation();
  const isActive = isServerActiveStatus(server.status);
  const { data, isPending, isError } = useQuery(serverQueries.telemetry(server.id));

  const samples = data?.samples ?? [];
  const latest = samples.at(-1);
  // The process readings of the run that is up now: a stop ends the earlier run's lines.
  const run = samples.slice(samples.map(s => s.process).lastIndexOf(null) + 1);
  const processNow = isActive ? latest?.process : null;

  const waitingReason = isError
    ? t('dashboard.telemetry.unavailable')
    : t('dashboard.telemetry.waiting');
  const processReason = isActive ? waitingReason : t('dashboard.telemetry.notRunning');

  const card = (
    label: string,
    icon: ReactNode,
    reading: { value: string; unit: string; note?: string; sparkline?: number[] } | null,
    reason: string,
  ) => {
    if (isPending) {
      return (
        <KpiCard
          label={label}
          icon={icon}
          isLoading
          aria-label={t('dashboard.telemetry.loading')}
        />
      );
    }
    if (reading) {
      return (
        <KpiCard
          label={label}
          icon={icon}
          value={reading.value}
          unit={reading.unit}
          delta={reading.note}
          sparkline={reading.sparkline}
        />
      );
    }
    return <KpiCard label={label} icon={icon} value="—" delta={reason} trend="neutral" />;
  };

  // A CPU share needs two samples: the first one has memory but no share yet.
  const measuring = t('dashboard.telemetry.measuring');
  const percent = (value: number | null | undefined) =>
    value === null || value === undefined ? null : value.toFixed(1);
  const cpuIcon = <Cpu aria-hidden="true" className="w-4 h-4" />;
  const memoryIcon = <MemoryStick aria-hidden="true" className="w-4 h-4" />;
  const gb = t('dashboard.telemetry.units.gb');

  const serverCpu = percent(processNow?.cpuPercent);
  const hostCpu = percent(latest?.host.cpuPercent);

  return (
    <>
      {card(
        t('dashboard.telemetry.serverCpu'),
        cpuIcon,
        serverCpu
          ? {
              value: serverCpu,
              unit: '%',
              sparkline: series(run, s => s.process?.cpuPercent ?? null),
            }
          : null,
        processNow ? measuring : processReason,
      )}
      {card(
        t('dashboard.telemetry.serverMemory'),
        memoryIcon,
        processNow
          ? {
              value: gigabytes(processNow.memoryBytes),
              unit: gb,
              sparkline: series(run, s => s.process?.memoryBytes ?? null),
            }
          : null,
        processReason,
      )}
      {card(
        t('dashboard.telemetry.hostCpu'),
        cpuIcon,
        hostCpu
          ? { value: hostCpu, unit: '%', sparkline: series(samples, s => s.host.cpuPercent) }
          : null,
        latest ? measuring : waitingReason,
      )}
      {card(
        t('dashboard.telemetry.hostMemory'),
        memoryIcon,
        latest
          ? {
              value: gigabytes(latest.host.memoryUsedBytes),
              unit: gb,
              note: t('dashboard.telemetry.ofTotal', {
                total: gigabytes(latest.host.memoryTotalBytes),
              }),
              sparkline: series(samples, s => s.host.memoryUsedBytes),
            }
          : null,
        waitingReason,
      )}
    </>
  );
}
