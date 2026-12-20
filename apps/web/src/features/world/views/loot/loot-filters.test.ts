import { describe, expect, it } from 'vitest';

import { item, spawn } from '../../__fixtures__/world';

import { filterLootItems, filterLootSpawnPoints } from './loot-filters';

const none = { query: '', categoryFilter: 'all', usageFilter: 'all', zeroSpawnOnly: false };

describe('filterLootItems', () => {
  const apple = item({ name: 'Apple', category: 'food', usages: ['Farm'] });
  const rifle = item({
    name: 'M4A1',
    category: 'weapons',
    usages: ['Military'],
    spawnPointCount: 0,
  });
  const dud = item({ name: 'Dud', nominal: 0, spawnPointCount: 0, category: null, usages: [] });
  const all = [apple, rifle, dud];

  it('returns everything with no filters', () => {
    expect(filterLootItems(all, none)).toEqual(all);
  });

  it('keeps only items with a nominal but no spawn points for zero-spawn', () => {
    expect(filterLootItems(all, { ...none, zeroSpawnOnly: true })).toEqual([rifle]);
  });

  it('filters by category case-insensitively', () => {
    expect(filterLootItems(all, { ...none, categoryFilter: 'WEAPONS' })).toEqual([rifle]);
  });

  it('drops items without a category when a category is chosen', () => {
    expect(filterLootItems([dud], { ...none, categoryFilter: 'food' })).toEqual([]);
  });

  it('filters by usage case-insensitively', () => {
    expect(filterLootItems(all, { ...none, usageFilter: 'farm' })).toEqual([apple]);
  });

  it('searches the name, trimmed and case-insensitive', () => {
    expect(filterLootItems(all, { ...none, query: '  m4a ' })).toEqual([rifle]);
  });

  it('combines filters with AND', () => {
    expect(filterLootItems(all, { ...none, query: 'a', usageFilter: 'military' })).toEqual([rifle]);
  });
});

describe('filterLootSpawnPoints', () => {
  const farmFood = spawn({ group: 'a', usages: ['Farm'], categories: ['food'] });
  const farmAnyCat = spawn({ group: 'b', usages: ['Farm'], categories: [] });
  const military = spawn({ group: 'c', usages: ['Military'], categories: ['weapons'] });
  const points = [farmFood, farmAnyCat, military];
  const base = { selectedItem: null, categoryFilter: 'all', usageFilter: 'all' };

  it('returns all points with no filters and no item', () => {
    expect(filterLootSpawnPoints(points, base)).toEqual(points);
  });

  it('applies the usage filter', () => {
    expect(filterLootSpawnPoints(points, { ...base, usageFilter: 'military' })).toEqual([military]);
  });

  it('keeps points with an empty category list when a category is chosen', () => {
    expect(filterLootSpawnPoints(points, { ...base, categoryFilter: 'food' })).toEqual([
      farmFood,
      farmAnyCat,
    ]);
  });

  it('narrows to the selected item usages', () => {
    const selectedItem = item({ usages: ['Military'], category: null });
    expect(filterLootSpawnPoints(points, { ...base, selectedItem })).toEqual([military]);
  });

  it('applies the category and usage filters even with a selected item', () => {
    const selectedItem = item({ usages: ['Farm', 'Military'], category: null });
    expect(
      filterLootSpawnPoints(points, { ...base, selectedItem, usageFilter: 'military' }),
    ).toEqual([military]);
  });

  it('narrows by the item category but accepts points with no categories', () => {
    const selectedItem = item({ usages: ['Farm'], category: 'weapons' });
    expect(filterLootSpawnPoints(points, { ...base, selectedItem })).toEqual([farmAnyCat]);
  });

  it('returns no points for a selected item without usages', () => {
    expect(filterLootSpawnPoints(points, { ...base, selectedItem: item({ usages: [] }) })).toEqual(
      [],
    );
  });
});
