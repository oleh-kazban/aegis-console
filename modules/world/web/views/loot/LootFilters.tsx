import { useTranslation } from 'react-i18next';

import { AlertTriangle, Radiation } from 'lucide-react';

import { Button, Select } from '@aegis/ui';

import type { LootOverlayMode } from '../../components/DayZMapCanvas';

const DISPLAY_MODES = ['both', 'heatmap', 'pins'] as const;

interface LootFiltersProps {
  categories: string[];
  usages: string[];
  zeroSpawnItems: number;
  zoneCount: number;
  categoryFilter: string;
  usageFilter: string;
  zeroSpawnOnly: boolean;
  displayMode: LootOverlayMode;
  showZones: boolean;
  onCategoryChange: (value: string) => void;
  onUsageChange: (value: string) => void;
  onZeroSpawnToggle: () => void;
  onDisplayModeChange: (mode: LootOverlayMode) => void;
  onZonesToggle: () => void;
}

export function LootFilters({
  categories,
  usages,
  zeroSpawnItems,
  zoneCount,
  categoryFilter,
  usageFilter,
  zeroSpawnOnly,
  displayMode,
  showZones,
  onCategoryChange,
  onUsageChange,
  onZeroSpawnToggle,
  onDisplayModeChange,
  onZonesToggle,
}: LootFiltersProps) {
  const { t } = useTranslation('world');

  const categoryOptions = [
    { value: 'all', label: t('loot.allCategories') },
    ...categories.map(c => ({ value: c, label: c })),
  ];
  const usageOptions = [
    { value: 'all', label: t('loot.allUsages') },
    ...usages.map(u => ({ value: u, label: u })),
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-44">
          <Select
            id="loot-category-filter"
            aria-label={t('loot.categoryLabel')}
            value={categoryFilter}
            options={categoryOptions}
            onChange={val => onCategoryChange(val ?? 'all')}
          />
        </div>
        <div className="w-44">
          <Select
            id="loot-usage-filter"
            aria-label={t('loot.usageLabel')}
            value={usageFilter}
            options={usageOptions}
            onChange={val => onUsageChange(val ?? 'all')}
          />
        </div>

        {zeroSpawnItems > 0 && (
          <Button
            variant={zeroSpawnOnly ? 'primary' : 'secondary'}
            leftIcon={AlertTriangle}
            aria-pressed={zeroSpawnOnly}
            onClick={onZeroSpawnToggle}
          >
            {t('loot.zeroSpawnBadge', { count: zeroSpawnItems })}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('loot.displayModeLabel')} className="inline-flex gap-1">
          {DISPLAY_MODES.map(mode => (
            <Button
              key={mode}
              variant={displayMode === mode ? 'primary' : 'secondary'}
              aria-pressed={displayMode === mode}
              onClick={() => onDisplayModeChange(mode)}
            >
              {t(`loot.mode.${mode}`)}
            </Button>
          ))}
        </div>

        {zoneCount > 0 && (
          <Button
            variant={showZones ? 'primary' : 'secondary'}
            leftIcon={Radiation}
            aria-pressed={showZones}
            onClick={onZonesToggle}
          >
            {t('loot.gasZones', { count: zoneCount })}
          </Button>
        )}
      </div>
    </div>
  );
}
