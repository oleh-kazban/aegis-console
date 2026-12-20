import type { LootItemSummaryDto, LootSpawnPointDto } from '@aegis/api-contracts';

export function filterLootItems(
  items: LootItemSummaryDto[],
  filters: { query: string; categoryFilter: string; usageFilter: string; zeroSpawnOnly: boolean },
): LootItemSummaryDto[] {
  const q = filters.query.trim().toLowerCase();
  const cat = filters.categoryFilter.toLowerCase();
  const usage = filters.usageFilter.toLowerCase();

  return items.filter(item => {
    if (filters.zeroSpawnOnly && !(item.nominal > 0 && item.spawnPointCount === 0)) return false;
    if (cat !== 'all' && item.category?.toLowerCase() !== cat) return false;
    if (usage !== 'all' && !item.usages.some(u => u.toLowerCase() === usage)) return false;
    return !q || item.name.toLowerCase().includes(q);
  });
}

function matchesFilters(sp: LootSpawnPointDto, cat: string, usage: string): boolean {
  if (
    cat !== 'all' &&
    sp.categories.length > 0 &&
    !sp.categories.some(c => c.toLowerCase() === cat)
  ) {
    return false;
  }
  return usage === 'all' || sp.usages.some(u => u.toLowerCase() === usage);
}

/** The category and usage filters always apply; a selected item narrows the result further. */
export function filterLootSpawnPoints(
  spawnPoints: LootSpawnPointDto[],
  filters: { selectedItem: LootItemSummaryDto | null; categoryFilter: string; usageFilter: string },
): LootSpawnPointDto[] {
  const cat = filters.categoryFilter.toLowerCase();
  const usage = filters.usageFilter.toLowerCase();
  const filtered = spawnPoints.filter(sp => matchesFilters(sp, cat, usage));

  const item = filters.selectedItem;
  if (!item) return filtered;
  if (item.usages.length === 0) return [];
  const usageNeedles = new Set(item.usages.map(u => u.toLowerCase()));
  const catNeedle = item.category?.toLowerCase() ?? null;
  return filtered.filter(
    sp =>
      sp.usages.some(u => usageNeedles.has(u.toLowerCase())) &&
      (!catNeedle ||
        sp.categories.length === 0 ||
        sp.categories.some(c => c.toLowerCase() === catNeedle)),
  );
}
