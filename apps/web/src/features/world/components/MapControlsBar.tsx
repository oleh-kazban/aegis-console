import { useTranslation } from 'react-i18next';

import { Compass, Grid, Layers, MapPin, Ruler } from 'lucide-react';

import type { MapPackManifestDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';

interface MapControlsBarProps {
  layers: MapPackManifestDto['layers'];
  activeLayerId: string;
  onSelectLayer: (layerId: string) => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  hasLandmarks: boolean;
  showLandmarks: boolean;
  onToggleLandmarks: () => void;
  measuring: boolean;
  onToggleMeasure: () => void;
  onResetView: () => void;
}

/** Top-right floating map controls. */
export function MapControlsBar({
  layers,
  activeLayerId,
  onSelectLayer,
  showGrid,
  onToggleGrid,
  hasLandmarks,
  showLandmarks,
  onToggleLandmarks,
  measuring,
  onToggleMeasure,
  onResetView,
}: MapControlsBarProps) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('world.map.controls.label')}
      className="pointer-events-auto absolute top-3 right-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 shadow-lg select-none"
      style={{ zIndex: 500 }}
    >
      {layers.length > 1 && (
        <div className="flex items-center gap-1 border-r border-[var(--color-border)] pr-1.5">
          <Layers className="h-3.5 w-3.5 text-[var(--color-text-secondary)]" aria-hidden="true" />
          {layers.map(layer => (
            <Button
              key={layer.id}
              variant={activeLayerId === layer.id ? 'primary' : 'secondary'}
              aria-pressed={activeLayerId === layer.id}
              onClick={() => onSelectLayer(layer.id)}
            >
              {layer.label}
            </Button>
          ))}
        </div>
      )}

      <Button
        variant={showGrid ? 'primary' : 'secondary'}
        aria-pressed={showGrid}
        leftIcon={Grid}
        title={t('world.canvas.toggleGrid')}
        onClick={onToggleGrid}
      >
        {t('world.map.controls.grid')}
      </Button>

      {hasLandmarks && (
        <Button
          variant={showLandmarks ? 'primary' : 'secondary'}
          aria-pressed={showLandmarks}
          leftIcon={MapPin}
          title={t('world.canvas.toggleLandmarks')}
          onClick={onToggleLandmarks}
        >
          {t('world.canvas.landmarks')}
        </Button>
      )}

      <Button
        variant={measuring ? 'primary' : 'secondary'}
        aria-pressed={measuring}
        leftIcon={Ruler}
        title={t('world.canvas.measureHint')}
        onClick={onToggleMeasure}
      >
        {t('world.canvas.measure')}
      </Button>

      <Button
        variant="secondary"
        icon={Compass}
        aria-label={t('world.canvas.resetView')}
        title={t('world.canvas.resetView')}
        onClick={onResetView}
      />
    </div>
  );
}
