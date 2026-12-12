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

type LoadLevel = 'normal' | 'high' | 'critical';

const LOAD_TONES = {
  high: {
    trend: 'warning',
    text: 'text-[var(--color-status-warning)]',
    stroke: 'var(--color-status-warning)',
  },
  critical: {
    trend: 'negative',
    text: 'text-[var(--color-status-danger)]',
    stroke: 'var(--color-status-danger)',
  },
} as const;

/** Replays the kept readings, oldest first: a level is left lower than it is entered. */
function loadLevel(inputs: (number | null)[]): LoadLevel {
  return inputs.reduce<LoadLevel>((level, input) => {
    if (input === null) return level;
    if (input > 90 || (level === 'critical' && input > 85)) return 'critical';
    if (input >= 75 || (level !== 'normal' && input >= 70)) return 'high';
    return 'normal';
  }, 'normal');
}

/** Host CPU load per sample: the average of the last six, so one spike raises no level. */
function hostCpuInputs(samples: ServerTelemetrySampleDto[]) {
  return samples.map((_, i) => {
    const values = samples
      .slice(Math.max(0, i - 5), i + 1)
      .map(s => s.host.cpuPercent)
      .filter((value): value is number => value !== null);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  });
}

const hostMemoryShare = ({ host }: ServerTelemetrySampleDto) =>
  host.memoryTotalBytes > 0 ? (host.memoryUsedBytes / host.memoryTotalBytes) * 100 : 0;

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
    reading: {
      value: string;
      unit: string;
      note?: string;
      sparkline?: number[];
      load?: LoadLevel;
    } | null,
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
      const { load } = reading;
      const raised = load === 'normal' ? undefined : load;
      const tone = raised && LOAD_TONES[raised];
      const stroke = load && (tone?.stroke ?? 'var(--color-text-muted)');
      const levelText = raised && t(`dashboard.telemetry.levels.${raised}`);
      const value = tone ? <span className={tone.text}>{reading.value}</span> : reading.value;

      // A second line across the full card width, so the level and the total stay on one line.
      if (reading.note) {
        return (
          <KpiCard label={label}>
            <KpiCard.Header>
              <KpiCard.Label>{label}</KpiCard.Label>
              <span className="text-[var(--color-text-muted)] shrink-0">{icon}</span>
            </KpiCard.Header>
            <div>
              <KpiCard.Body>
                <KpiCard.Value unit={reading.unit}>{value}</KpiCard.Value>
                {reading.sparkline && <KpiCard.Sparkline data={reading.sparkline} color={stroke} />}
              </KpiCard.Body>
              <KpiCard.Delta trend={tone?.trend} className="-mr-2 whitespace-nowrap">
                {tone ? (
                  <span>
                    {levelText}
                    <span className="text-[var(--color-text-muted)]"> · {reading.note}</span>
                  </span>
                ) : (
                  reading.note
                )}
              </KpiCard.Delta>
            </div>
          </KpiCard>
        );
      }
      return (
        <KpiCard
          label={label}
          icon={icon}
          value={value}
          unit={reading.unit}
          // The no-break space keeps the line, so the number does not move on a level change.
          delta={levelText ?? (load && '\u00A0')}
          trend={tone?.trend}
          sparkline={reading.sparkline}
          sparklineColor={stroke}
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
  // Without a total there is no share, so the number stays the used GB.
  const hasMemoryTotal = !!latest && latest.host.memoryTotalBytes > 0;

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
          ? {
              value: hostCpu,
              unit: '%',
              sparkline: series(samples, s => s.host.cpuPercent),
              load: loadLevel(hostCpuInputs(samples)),
            }
          : null,
        latest ? measuring : waitingReason,
      )}
      {card(
        t('dashboard.telemetry.hostMemory'),
        memoryIcon,
        latest
          ? {
              value: hasMemoryTotal
                ? hostMemoryShare(latest).toFixed(1)
                : gigabytes(latest.host.memoryUsedBytes),
              unit: hasMemoryTotal ? '%' : gb,
              note: t('dashboard.telemetry.usedOfTotal', {
                used: gigabytes(latest.host.memoryUsedBytes),
                total: gigabytes(latest.host.memoryTotalBytes),
              }),
              sparkline: series(samples, s => s.host.memoryUsedBytes),
              load: loadLevel(samples.map(hostMemoryShare)),
            }
          : null,
        waitingReason,
      )}
    </>
  );
}
