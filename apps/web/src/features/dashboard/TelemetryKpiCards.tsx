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
 * query feeds all four cards; the server pushes new samples, so there is no polling. Says why
 * there is no number while the server is down or has not been sampled yet.
 */
export function TelemetryKpiCards({ server }: { server: ServerSummaryDto }) {
  const { t } = useTranslation();
  const isActive = isServerActiveStatus(server.status);
  const { data, isPending, isError } = useQuery(
    serverQueries.telemetry(server.id, { enabled: isActive }),
  );

  const samples = isActive ? (data?.samples ?? []) : [];
  const latest = samples.at(-1);
  const isLoading = isActive && isPending;

  let reason = t('dashboard.telemetry.waiting');
  if (!isActive) reason = t('dashboard.telemetry.notRunning');
  else if (isError) reason = t('dashboard.telemetry.unavailable');

  const card = (
    label: string,
    icon: ReactNode,
    reading:
      { value: string | null; unit?: string; note?: string; sparkline?: number[] } | undefined,
  ) => {
    if (isLoading) {
      return (
        <KpiCard
          label={label}
          icon={icon}
          isLoading
          aria-label={t('dashboard.telemetry.loading')}
        />
      );
    }
    if (reading?.value) {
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
    // A CPU share needs two samples: the first one of a run has memory but no share yet.
    return (
      <KpiCard
        label={label}
        icon={icon}
        value="—"
        delta={latest ? t('dashboard.telemetry.measuring') : reason}
        trend="neutral"
      />
    );
  };

  const percent = (value: number | null | undefined) =>
    value === null || value === undefined ? null : value.toFixed(1);
  const cpuIcon = <Cpu aria-hidden="true" className="w-4 h-4" />;
  const memoryIcon = <MemoryStick aria-hidden="true" className="w-4 h-4" />;

  return (
    <>
      {card(t('dashboard.telemetry.serverCpu'), cpuIcon, {
        value: percent(latest?.process.cpuPercent),
        unit: '%',
        sparkline: series(samples, s => s.process.cpuPercent),
      })}
      {card(
        t('dashboard.telemetry.serverMemory'),
        memoryIcon,
        latest && {
          value: gigabytes(latest.process.memoryBytes),
          unit: t('dashboard.telemetry.units.gb'),
          sparkline: series(samples, s => s.process.memoryBytes),
        },
      )}
      {card(t('dashboard.telemetry.hostCpu'), cpuIcon, {
        value: percent(latest?.host.cpuPercent),
        unit: '%',
        sparkline: series(samples, s => s.host.cpuPercent),
      })}
      {card(
        t('dashboard.telemetry.hostMemory'),
        memoryIcon,
        latest && {
          value: gigabytes(latest.host.memoryUsedBytes),
          unit: t('dashboard.telemetry.units.gb'),
          note: t('dashboard.telemetry.ofTotal', {
            total: gigabytes(latest.host.memoryTotalBytes),
          }),
          sparkline: series(samples, s => s.host.memoryUsedBytes),
        },
      )}
    </>
  );
}
