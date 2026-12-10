import { describe, expect, it, vi } from 'vitest';

import type { ServerModDto } from '@aegis/api-contracts';

import { DEFAULT_MOD_COLUMNS } from './mods.columns';
import { buildModRowMenuOptions, formatByteSize, MOD_COLUMN_REGISTRY } from './mods.table-columns';

const NOW_ISO = '2026-11-10T10:00:00.000Z';

const workshopMod: ServerModDto = {
  id: 'mod-1',
  serverId: 'server-1',
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: '1559212036',
  workshopUrl: null,
  folderName: '@CF',
  name: 'CF',
  sizeBytes: 1024,
  remoteUpdatedAt: NOW_ISO,
  syncedWorkshopUpdatedAt: NOW_ISO,
  lastSyncedAt: NOW_ISO,
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: 0,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};
const localMod: ServerModDto = {
  ...workshopMod,
  sourceType: 'local',
  workshopId: null,
  syncStatus: 'local',
};

function build(
  overrides: Partial<Parameters<typeof buildModRowMenuOptions>[0]> = {},
): ReturnType<typeof buildModRowMenuOptions> {
  return buildModRowMenuOptions({
    mod: workshopMod,
    index: 1,
    totalMods: 3,
    isServerLocked: false,
    canReorder: true,
    onEdit: vi.fn(),
    onMarkSynced: vi.fn(),
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  });
}

const byId = (options: ReturnType<typeof build>, id: string) => options.find(o => o.id === id);

describe('formatByteSize', () => {
  it.each([
    [null, '—'],
    [0, '—'],
    [-5, '—'],
    [1024 * 1024, '1.0 MB'],
    [5 * 1024 * 1024, '5.0 MB'],
    [1.5 * 1024 * 1024, '1.5 MB'],
    [1024 * 1024 * 1023, '1023.0 MB'],
    [1024 * 1024 * 1024, '1.00 GB'],
    [2.5 * 1024 * 1024 * 1024, '2.50 GB'],
  ])('formats %s as %s', (bytes, expected) => {
    expect(formatByteSize(bytes)).toBe(expected);
  });
});

describe('buildModRowMenuOptions', () => {
  it('lists edit, mark-synced, move up, move down and delete for a workshop mod', () => {
    expect(build().map(o => o.id)).toEqual([
      'edit',
      'mark-synced',
      'move-up',
      'move-down',
      'delete',
    ]);
  });

  it('omits mark-synced for a local mod', () => {
    expect(build({ mod: localMod }).map(o => o.id)).toEqual([
      'edit',
      'move-up',
      'move-down',
      'delete',
    ]);
  });

  it('uses the expected labels and marks only delete as destructive', () => {
    const options = build();

    expect(options.map(o => o.label)).toEqual([
      'Edit',
      'Mark as synced',
      'Move up',
      'Move down',
      'Delete',
    ]);
    expect(options.filter(o => o.destructive).map(o => o.id)).toEqual(['delete']);
  });

  it('enables everything for an unlocked server in the middle of the list', () => {
    expect(build().every(o => !o.disabled)).toBe(true);
  });

  it('disables edit, mark-synced and delete when the server is locked, not the moves', () => {
    const options = build({ isServerLocked: true });

    expect(byId(options, 'edit')?.disabled).toBe(true);
    expect(byId(options, 'mark-synced')?.disabled).toBe(true);
    expect(byId(options, 'delete')?.disabled).toBe(true);
    expect(byId(options, 'move-up')?.disabled).toBe(false);
    expect(byId(options, 'move-down')?.disabled).toBe(false);
  });

  it('disables move up at index 0 only', () => {
    const options = build({ index: 0 });

    expect(byId(options, 'move-up')?.disabled).toBe(true);
    expect(byId(options, 'move-down')?.disabled).toBe(false);
  });

  it('disables move down at the last index only', () => {
    const options = build({ index: 2, totalMods: 3 });

    expect(byId(options, 'move-down')?.disabled).toBe(true);
    expect(byId(options, 'move-up')?.disabled).toBe(false);
  });

  it('disables both moves when reordering is not allowed, leaving edit and delete enabled', () => {
    const options = build({ canReorder: false });

    expect(byId(options, 'move-up')?.disabled).toBe(true);
    expect(byId(options, 'move-down')?.disabled).toBe(true);
    expect(byId(options, 'edit')?.disabled).toBe(false);
    expect(byId(options, 'delete')?.disabled).toBe(false);
  });

  it('wires each option to its callback', () => {
    const handlers = {
      onEdit: vi.fn(),
      onMarkSynced: vi.fn(),
      onMoveUp: vi.fn(),
      onMoveDown: vi.fn(),
      onDelete: vi.fn(),
    };
    const options = build(handlers);

    byId(options, 'edit')?.onSelect();
    byId(options, 'mark-synced')?.onSelect();
    byId(options, 'move-up')?.onSelect();
    byId(options, 'move-down')?.onSelect();
    byId(options, 'delete')?.onSelect();

    for (const handler of Object.values(handlers)) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });
});

describe('MOD_COLUMN_REGISTRY', () => {
  it('defines every default column with the same label', () => {
    for (const col of DEFAULT_MOD_COLUMNS) {
      expect(MOD_COLUMN_REGISTRY[col.id as keyof typeof MOD_COLUMN_REGISTRY].label).toBe(col.label);
    }
  });

  it('maps sortable columns to their sort keys and leaves folder and actions unsortable', () => {
    expect(MOD_COLUMN_REGISTRY.order.sortKey).toBe('order');
    expect(MOD_COLUMN_REGISTRY.mod.sortKey).toBe('name');
    expect(MOD_COLUMN_REGISTRY.syncStatus.sortKey).toBe('syncStatus');
    expect(MOD_COLUMN_REGISTRY.enabled.sortKey).toBe('enabled');
    expect(MOD_COLUMN_REGISTRY.folderName.sortKey).toBeUndefined();
    expect(MOD_COLUMN_REGISTRY.actions.sortKey).toBeUndefined();
  });

  it('pins only the enabled and actions columns on narrow screens (TD-UI-054)', () => {
    const pinned = Object.entries(MOD_COLUMN_REGISTRY)
      .filter(([, def]) => def.cellClassName?.includes('max-md:sticky'))
      .map(([id]) => id);

    expect(pinned).toEqual(['enabled', 'actions']);
    expect(MOD_COLUMN_REGISTRY.enabled.headClassName).toContain('max-md:sticky');
    expect(MOD_COLUMN_REGISTRY.actions.headClassName).toContain('max-md:sticky');
  });

  it('aligns the enabled column center and the actions column right', () => {
    expect(MOD_COLUMN_REGISTRY.enabled.align).toBe('center');
    expect(MOD_COLUMN_REGISTRY.actions.align).toBe('right');
  });
});
