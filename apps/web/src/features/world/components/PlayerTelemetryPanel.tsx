import { useTranslation } from 'react-i18next';

import type { TFunction } from 'i18next';
import { Activity, Car, Crosshair, Hand, HeartPulse, ShieldCheck, X } from 'lucide-react';

import type { TacticalPlayerDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';

type TerjeStats = NonNullable<TacticalPlayerDto['terje']>;

interface PlayerTelemetryPanelProps {
  player: TacticalPlayerDto;
  onFocus: () => void;
  onClose: () => void;
}

interface AfflictionBadge {
  label: string;
  severe: boolean;
}

function collectTerjeAfflictions(terje: TerjeStats, t: TFunction): AfflictionBadge[] {
  const key = 'world.playerPanel.afflictions.';
  const list: AfflictionBadge[] = [];
  if (terje.zVirusLevel)
    list.push({ label: t(`${key}zVirus`, { level: terje.zVirusLevel }), severe: true });
  if (terje.sepsisLevel)
    list.push({ label: t(`${key}sepsis`, { level: terje.sepsisLevel }), severe: true });
  if (terje.poisonLevel)
    list.push({ label: t(`${key}poison`, { level: terje.poisonLevel }), severe: true });
  if (terje.overdoseLevel)
    list.push({ label: t(`${key}overdose`, { level: terje.overdoseLevel }), severe: true });
  if (terje.biohazardLevel)
    list.push({ label: t(`${key}biohazard`, { level: terje.biohazardLevel }), severe: true });
  if (terje.influenzaLevel)
    list.push({ label: t(`${key}influenza`, { level: terje.influenzaLevel }), severe: false });
  if (terje.hematomas)
    list.push({ label: t(`${key}hematomas`, { count: terje.hematomas }), severe: false });
  if (terje.contusion) list.push({ label: t(`${key}contusion`), severe: false });
  return list;
}

function getStatusDotClass(player: TacticalPlayerDto): string {
  if (!player.online) return 'bg-[var(--color-text-muted)]';
  if (player.alive === false) return 'bg-[var(--color-danger)]';
  if (player.unconscious) return 'bg-[var(--color-warning)]';
  return 'bg-[var(--color-success)]';
}

function TerjeStatsSection({ terje }: { terje: TerjeStats }) {
  const { t } = useTranslation();
  const afflictions = collectTerjeAfflictions(terje, t);
  const mindLevel = terje.mindLevel ?? 0;
  const painLevel = terje.painLevel ?? 0;
  const radLevel = terje.radiationLevel ?? 0;
  const radValue = terje.radiationValue ?? 0;

  return (
    <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-main)]">
        <Activity className="h-3.5 w-3.5 text-[var(--color-warning)]" />
        <span>{t('world.tactical.inspector.terjeTitle')}</span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <MetricCell
          label={t('world.tactical.inspector.mind')}
          value={t('world.tactical.inspector.level', { level: mindLevel })}
          warn={mindLevel >= 2}
        />
        <MetricCell
          label={t('world.tactical.inspector.pain')}
          value={t('world.tactical.inspector.level', { level: painLevel })}
          warn={painLevel > 0}
        />
        <MetricCell
          label={t('world.tactical.inspector.radiation')}
          value={
            radValue > 0
              ? `${t('world.tactical.inspector.level', { level: radLevel })} (${radValue})`
              : t('world.tactical.inspector.level', { level: radLevel })
          }
          warn={radLevel > 0 || radValue > 0}
        />
      </div>

      {afflictions.length === 0 ? (
        <div className="flex items-center gap-1.5 rounded-md bg-[var(--color-success-light)] px-2 py-1 text-xs text-[var(--color-success)]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>{t('world.tactical.inspector.noAfflictions')}</span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {afflictions.map(item => (
            <span
              key={item.label}
              className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                item.severe
                  ? 'bg-[var(--color-danger-light)] text-[var(--color-danger)]'
                  : 'bg-[var(--color-warning-light)] text-[var(--color-warning)]'
              }`}
            >
              {item.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function MetricCell({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5">
      <div className="text-xs font-medium text-[var(--color-text-secondary)]">{label}</div>
      <div
        className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
          warn ? 'text-[var(--color-warning)]' : 'text-[var(--color-text-main)]'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

export function PlayerTelemetryPanel({ player, onFocus, onClose }: PlayerTelemetryPanelProps) {
  const { t } = useTranslation();
  const hasVitals =
    player.health != null || player.blood != null || player.energy != null || player.water != null;

  return (
    <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${getStatusDotClass(player)}`} />
            <span className="truncate text-sm font-semibold text-[var(--color-text-main)]">
              {player.name}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-xs text-[var(--color-text-secondary)] tabular-nums">
            {Math.round(player.x)}, {Math.round(player.z)}
            {player.y !== null
              ? ` · ${t('world.playerPanel.altitude', { value: Math.round(player.y) })}`
              : ''}
            {player.heading !== null ? ` · ${Math.round(player.heading)}°` : ''}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            icon={Crosshair}
            title={t('world.tactical.inspector.locate')}
            aria-label={t('world.tactical.inspector.locate')}
            onClick={onFocus}
          />
          <Button
            variant="ghost"
            icon={X}
            title={t('world.tactical.inspector.close')}
            aria-label={t('world.tactical.inspector.close')}
            onClick={onClose}
          />
        </div>
      </div>

      {hasVitals && (
        <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-main)]">
            <HeartPulse className="h-3.5 w-3.5 text-[var(--color-success)]" />
            <span>{t('world.tactical.inspector.vitals')}</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {player.health != null && (
              <MetricCell
                label={t('world.tactical.inspector.health')}
                value={`${Math.round(player.health)}`}
                warn={player.health < 50}
              />
            )}
            {player.blood != null && (
              <MetricCell
                label={t('world.tactical.inspector.blood')}
                value={`${Math.round(player.blood)}`}
                warn={player.blood < 3500}
              />
            )}
            {player.energy != null && (
              <MetricCell
                label={t('world.tactical.inspector.energy')}
                value={`${Math.round(player.energy)}`}
                warn={player.energy < 300}
              />
            )}
            {player.water != null && (
              <MetricCell
                label={t('world.tactical.inspector.water')}
                value={`${Math.round(player.water)}`}
                warn={player.water < 300}
              />
            )}
          </div>

          {(Boolean(player.bleedingSources) || player.unconscious || player.alive === false) && (
            <div className="flex flex-wrap gap-1.5">
              {player.alive === false && (
                <span className="rounded-md bg-[var(--color-danger-light)] px-2 py-0.5 text-xs font-medium text-[var(--color-danger)]">
                  {t('world.tactical.inspector.dead')}
                </span>
              )}
              {player.unconscious && (
                <span className="rounded-md bg-[var(--color-warning-light)] px-2 py-0.5 text-xs font-medium text-[var(--color-warning)]">
                  {t('world.tactical.inspector.unconscious')}
                </span>
              )}
              {Boolean(player.bleedingSources) && (
                <span className="rounded-md bg-[var(--color-danger-light)] px-2 py-0.5 text-xs font-medium text-[var(--color-danger)]">
                  {t('world.tactical.inspector.bleeding', { count: player.bleedingSources })}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {(player.itemInHands || player.vehicleType) && (
        <div className="space-y-1.5 border-t border-[var(--color-border)] pt-3 text-xs">
          {player.itemInHands && (
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                <Hand className="h-3.5 w-3.5" />
                {t('world.tactical.inspector.hands')}
              </span>
              <span className="truncate font-mono text-[var(--color-text-main)]">
                {player.itemInHands}
              </span>
            </div>
          )}
          {player.vehicleType && (
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                <Car className="h-3.5 w-3.5" />
                {t('world.tactical.inspector.vehicle')}
              </span>
              <span className="truncate font-mono text-[var(--color-text-main)]">
                {player.vehicleType}
              </span>
            </div>
          )}
        </div>
      )}

      {player.terje && <TerjeStatsSection terje={player.terje} />}
    </div>
  );
}
