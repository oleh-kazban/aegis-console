import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ServerModDto } from '@aegis/api-contracts';

import { DEFAULT_MOD_COLUMNS, MOD_COLUMNS_STORAGE_KEY } from '../mods.columns';

import { useModsTableState } from './useModsTableState';

const NOW_ISO = '2026-11-10T10:00:00.000Z';

function makeMod(overrides: Partial<ServerModDto>): ServerModDto {
  return {
    id: 'id-0',
    serverId: 'server-1',
    sourceType: 'workshop',
    loadTarget: 'client_server',
    workshopId: '1559212036',
    workshopUrl: null,
    folderName: '@CF',
    name: 'CF',
    sizeBytes: 1024,
    remoteUpdatedAt: NOW_ISO,
    remoteCheckedAt: null,
    syncedWorkshopUpdatedAt: NOW_ISO,
    lastSyncedAt: NOW_ISO,
    syncStatus: 'up_to_date',
    enabled: true,
    loadOrder: 0,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

const cf = makeMod({ id: 'cf', name: 'CF', folderName: '@CF', workshopId: '111', loadOrder: 0 });
const cot = makeMod({
  id: 'cot',
  name: 'Community Online Tools',
  folderName: '@COT',
  workshopId: '222',
  syncStatus: 'update_available',
  loadOrder: 1,
});
const scripts = makeMod({
  id: 'scripts',
  name: 'Server Scripts',
  folderName: '@ServerScripts',
  workshopId: null,
  sourceType: 'local',
  loadTarget: 'server_only',
  syncStatus: 'local',
  loadOrder: 2,
});
const MODS = [cf, cot, scripts];

const ids = (mods: ServerModDto[]) => mods.map(m => m.id);

describe('useModsTableState', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts unfiltered, in load order, with the default columns', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    expect(ids(result.current.sortedMods)).toEqual(['cf', 'cot', 'scripts']);
    expect(result.current.searchQuery).toBe('');
    expect(result.current.statusFilter).toBe('all');
    expect(result.current.targetFilter).toBe('all');
    expect(result.current.sortState).toEqual({ key: 'order', direction: 'asc' });
    expect(result.current.isFiltered).toBe(false);
    expect(result.current.isCustomSorted).toBe(false);
    expect(result.current.columns).toEqual(DEFAULT_MOD_COLUMNS);
    expect(result.current.visibleColumns.map(c => c.id)).toEqual([
      'order',
      'mod',
      'folderName',
      'loadTarget',
      'sizeBytes',
      'syncStatus',
      'enabled',
      'actions',
    ]);
  });

  it('searches name, folder name and workshop id, trimmed and case-insensitive', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.setSearchQuery('  ONLINE '));
    expect(ids(result.current.sortedMods)).toEqual(['cot']);
    expect(result.current.isFiltered).toBe(true);

    act(() => result.current.setSearchQuery('@serverscripts'));
    expect(ids(result.current.sortedMods)).toEqual(['scripts']);

    act(() => result.current.setSearchQuery('111'));
    expect(ids(result.current.sortedMods)).toEqual(['cf']);

    act(() => result.current.setSearchQuery('nothing-matches'));
    expect(result.current.sortedMods).toEqual([]);
  });

  it('treats a whitespace-only search as not filtered', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.setSearchQuery('   '));

    expect(result.current.isFiltered).toBe(false);
    expect(result.current.sortedMods).toHaveLength(3);
  });

  it('filters by sync status and by load target', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.setStatusFilter('update_available'));
    expect(ids(result.current.sortedMods)).toEqual(['cot']);
    expect(result.current.isFiltered).toBe(true);

    act(() => result.current.setStatusFilter('all'));
    act(() => result.current.setTargetFilter('server_only'));
    expect(ids(result.current.sortedMods)).toEqual(['scripts']);
    expect(result.current.isFiltered).toBe(true);
  });

  it('combines search, status and target filters', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => {
      result.current.setStatusFilter('update_available');
      result.current.setTargetFilter('server_only');
    });

    expect(result.current.sortedMods).toEqual([]);
  });

  it('cycles sort asc, desc, then back to load order when a column header is clicked', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.handleSort('name'));
    expect(result.current.sortState).toEqual({ key: 'name', direction: 'asc' });
    expect(ids(result.current.sortedMods)).toEqual(['cf', 'cot', 'scripts']);
    expect(result.current.isCustomSorted).toBe(true);

    act(() => result.current.handleSort('name'));
    expect(result.current.sortState).toEqual({ key: 'name', direction: 'desc' });
    expect(ids(result.current.sortedMods)).toEqual(['scripts', 'cot', 'cf']);

    act(() => result.current.handleSort('name'));
    expect(result.current.sortState).toEqual({ key: 'order', direction: 'asc' });
    expect(result.current.isCustomSorted).toBe(false);
  });

  it('sorts by load order descending when the order header is clicked on the default sort', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.handleSort('order'));

    expect(ids(result.current.sortedMods)).toEqual(['scripts', 'cot', 'cf']);
    expect(result.current.isCustomSorted).toBe(true);
  });

  it('breaks sort ties by load order', () => {
    const a = makeMod({ id: 'a', name: 'Same', loadOrder: 2 });
    const b = makeMod({ id: 'b', name: 'Same', loadOrder: 0 });
    const c = makeMod({ id: 'c', name: 'Same', loadOrder: 1 });
    const { result } = renderHook(() => useModsTableState([a, b, c]));

    act(() => result.current.handleSort('name'));
    expect(ids(result.current.sortedMods)).toEqual(['b', 'c', 'a']);

    act(() => result.current.handleSort('name'));
    expect(ids(result.current.sortedMods)).toEqual(['b', 'c', 'a']);
  });

  it('resetSort returns to the default load order sort', () => {
    const { result } = renderHook(() => useModsTableState(MODS));
    act(() => result.current.handleSort('name'));

    act(() => result.current.resetSort());

    expect(result.current.sortState).toEqual({ key: 'order', direction: 'asc' });
    expect(result.current.isCustomSorted).toBe(false);
  });

  it('hides and shows a column and persists the choice to localStorage', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.handleColumnVisibilityChange('sizeBytes', false));
    expect(result.current.visibleColumns.map(c => c.id)).not.toContain('sizeBytes');
    const stored = window.localStorage.getItem(MOD_COLUMNS_STORAGE_KEY) ?? '';
    expect(stored).toContain('sizeBytes');

    act(() => result.current.handleColumnVisibilityChange('sizeBytes', true));
    expect(result.current.visibleColumns.map(c => c.id)).toContain('sizeBytes');
  });

  it('ignores attempts to hide a locked column', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => {
      result.current.handleColumnVisibilityChange('order', false);
      result.current.handleColumnVisibilityChange('mod', false);
      result.current.handleColumnVisibilityChange('enabled', false);
      result.current.handleColumnVisibilityChange('actions', false);
    });

    const visible = result.current.visibleColumns.map(c => c.id);
    expect(visible).toEqual(expect.arrayContaining(['order', 'mod', 'enabled', 'actions']));
  });

  it('reorders columns, keeping every column present', () => {
    const { result } = renderHook(() => useModsTableState(MODS));
    const reordered = [...result.current.columns];
    const [moved] = reordered.splice(3, 1);
    if (moved) reordered.splice(2, 0, moved);

    act(() => result.current.handleColumnsReorder(reordered));

    expect(result.current.columns.map(c => c.id)).toEqual(reordered.map(c => c.id));
  });

  it('shows all columns and resets columns to the defaults', () => {
    const { result } = renderHook(() => useModsTableState(MODS));

    act(() => result.current.handleShowAllColumns());
    expect(result.current.visibleColumns).toHaveLength(DEFAULT_MOD_COLUMNS.length);

    act(() => result.current.handleColumnVisibilityChange('folderName', false));
    act(() => result.current.handleResetColumns());
    expect(result.current.columns).toEqual(DEFAULT_MOD_COLUMNS);
  });

  it('restores persisted column visibility on mount', () => {
    window.localStorage.setItem(
      MOD_COLUMNS_STORAGE_KEY,
      JSON.stringify(
        DEFAULT_MOD_COLUMNS.map(col =>
          col.id === 'folderName' ? { ...col, isVisible: false } : col,
        ),
      ),
    );

    const { result } = renderHook(() => useModsTableState(MODS));

    expect(result.current.visibleColumns.map(c => c.id)).not.toContain('folderName');
  });
});
