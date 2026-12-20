import { useTranslation } from 'react-i18next';

import { Flame, Search, X } from 'lucide-react';

import type { LootItemSummaryDto } from '@aegis/api-contracts';
import { Button, Card, Input } from '@aegis/ui';

const MAX_LISTED_ITEMS = 250;

interface LootItemListProps {
  hasMissionFiles: boolean;
  filteredItems: LootItemSummaryDto[];
  matchingBuildings: number;
  itemSearch: string;
  selectedItem: LootItemSummaryDto | null;
  onItemSearchChange: (val: string) => void;
  onSelectItem: (name: string | null) => void;
}

function itemMeta(item: LootItemSummaryDto, noUsages: string): string {
  const usages = item.usages.join(', ') || noUsages;
  return item.tiers.length > 0 ? `${usages} · ${item.tiers.join(', ')}` : usages;
}

export function LootItemList({
  hasMissionFiles,
  filteredItems,
  matchingBuildings,
  itemSearch,
  selectedItem,
  onItemSearchChange,
  onSelectItem,
}: LootItemListProps) {
  const { t } = useTranslation();
  const noUsages = t('world.loot.noUsages');
  const listed = filteredItems.slice(0, MAX_LISTED_ITEMS);

  return (
    <Card
      title={t('world.loot.finderTitle')}
      subtitle={t('world.loot.matchingBuildings', { count: matchingBuildings })}
    >
      <div className="space-y-3">
        <Input
          id="loot-item-search"
          placeholder={t('world.loot.searchItems')}
          value={itemSearch}
          onChange={e => onItemSearchChange(e.target.value)}
          leftIcon={Search}
        />

        {selectedItem && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary-light)] px-3 py-2 text-xs">
            <div className="min-w-0">
              <div className="truncate font-semibold text-[var(--color-text-main)]">
                {selectedItem.name}
              </div>
              <div className="truncate text-[var(--color-text-secondary)]">
                {itemMeta(selectedItem, noUsages)}
              </div>
            </div>
            <Button
              variant="ghost"
              icon={X}
              onClick={() => onSelectItem(null)}
              aria-label={t('world.loot.clearSelection')}
            />
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--color-border)] px-4 py-10 text-center">
            <Flame className="h-6 w-6 text-[var(--color-text-secondary)]" />
            <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
              {hasMissionFiles ? t('world.loot.noMatchingItems') : t('world.loot.noMissionFiles')}
            </p>
          </div>
        ) : (
          <>
            <ul className="max-h-96 divide-y divide-[var(--color-border)] overflow-y-auto rounded-lg border border-[var(--color-border)]">
              {listed.map(item => {
                const isSelected = item.name === selectedItem?.name;
                const isDead = item.nominal > 0 && item.spawnPointCount === 0;
                return (
                  <li key={item.name}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSelectItem(isSelected ? null : item.name)}
                      className={`flex min-h-9 w-full items-center justify-between gap-2 px-3 py-2 text-left transition focus-visible:focus-ring ${
                        isSelected
                          ? 'bg-[var(--color-primary-light)]'
                          : 'hover:bg-[var(--color-surface-subtle)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs font-semibold text-[var(--color-text-main)]">
                          {item.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--color-text-secondary)]">
                          {itemMeta(item, noUsages)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                        <div className="text-[var(--color-text-main)]">
                          {t('world.loot.itemNominal', { value: item.nominal })}
                        </div>
                        <div
                          className={
                            isDead
                              ? 'font-semibold text-[var(--color-status-warning)]'
                              : 'text-[var(--color-text-secondary)]'
                          }
                        >
                          {t('world.loot.itemPoints', { value: item.spawnPointCount })}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {filteredItems.length > listed.length && (
              <p className="text-xs text-[var(--color-text-secondary)]">
                {t('world.loot.itemsShowing', {
                  shown: listed.length,
                  total: filteredItems.length,
                })}
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
