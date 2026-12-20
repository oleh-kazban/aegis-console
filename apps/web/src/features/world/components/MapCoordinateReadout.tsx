import { useTranslation } from 'react-i18next';

import { Check, Crosshair } from 'lucide-react';

interface MapCoordinateReadoutProps {
  coords: { x: number; z: number } | null;
  copied: boolean;
}

/** Bottom-left cursor coordinate readout. */
export function MapCoordinateReadout({ coords, copied }: MapCoordinateReadoutProps) {
  const { t } = useTranslation();
  return (
    <div
      className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-lg border border-[var(--color-on-image-surface)] bg-[var(--color-scrim)] px-3 py-1.5 font-mono text-xs tabular-nums text-[var(--color-on-image)] shadow-lg select-none"
      style={{ zIndex: 500 }}
    >
      <Crosshair className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
      {coords ? (
        <span>{t('world.map.coordinates', { x: coords.x, z: coords.z })}</span>
      ) : (
        <span className="opacity-80">{t('world.canvas.hoverHint')}</span>
      )}
      {copied && (
        <span className="ml-1 inline-flex items-center gap-1 text-[var(--color-success)]">
          <Check className="h-3 w-3" />
          {t('world.canvas.copied')}
        </span>
      )}
    </div>
  );
}
