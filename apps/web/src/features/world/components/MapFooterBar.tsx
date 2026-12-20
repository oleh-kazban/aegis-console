import { useTranslation } from 'react-i18next';

import type { MapOverlayLayerDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';

import { overlayLabel } from '../overlay-label';

interface MapFooterBarProps {
  overlays: MapOverlayLayerDto[];
  playerCount: number;
  showPlayers: boolean;
  onTogglePlayers: () => void;
  enabledOverlays: Record<string, boolean>;
  onToggleOverlay: (layerId: string) => void;
}

/** Docked footer bar for optional map overlays + active color legends (never overlaps map controls). */
export function MapFooterBar({
  overlays,
  playerCount,
  showPlayers,
  onTogglePlayers,
  enabledOverlays,
  onToggleOverlay,
}: MapFooterBarProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 select-none">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Button
          variant={showPlayers ? 'primary' : 'secondary'}
          aria-pressed={showPlayers}
          className="tabular-nums"
          onClick={onTogglePlayers}
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-success)]"
            style={{ opacity: showPlayers ? 1 : 0.65 }}
          />
          <span>{t('world.map.playersToggle', { count: playerCount })}</span>
        </Button>
        {overlays.map(layer => {
          const active = Boolean(enabledOverlays[layer.id]);
          return (
            <Button
              key={layer.id}
              variant={active ? 'primary' : 'secondary'}
              aria-pressed={active}
              className="tabular-nums"
              onClick={() => onToggleOverlay(layer.id)}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: layer.color, opacity: active ? 1 : 0.65 }}
              />
              <span>
                {overlayLabel(t, layer)} ({layer.count})
              </span>
            </Button>
          );
        })}
      </div>

      {overlays
        .filter(layer => enabledOverlays[layer.id] && (layer.legend?.length ?? 0) > 0)
        .map(layer => (
          <div
            key={`legend-${layer.id}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--color-border)] pt-2 text-xs text-[var(--color-text-secondary)]"
          >
            <span className="font-semibold text-[var(--color-text-main)]">
              {overlayLabel(t, layer)}:
            </span>
            {layer.legend?.map(item => (
              <span
                key={item.labelKey ?? item.label}
                className="inline-flex items-center gap-1 tabular-nums"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span>
                  {overlayLabel(t, item)} ({item.count})
                </span>
              </span>
            ))}
          </div>
        ))}
    </div>
  );
}
