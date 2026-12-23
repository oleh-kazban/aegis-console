import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ServerModDto } from '@aegis/api-contracts';
import { useSortableList } from '@aegis/ui';

import { DEFAULT_MOD_COLUMNS, DEFAULT_SORT_STATE } from '../mods.columns';

import { ModsTable } from './ModsTable';

type Props = Parameters<typeof ModsTable>[0];

const NOW_ISO = '2026-11-10T10:00:00.000Z';

function makeMod(overrides: Partial<ServerModDto>): ServerModDto {
  return {
    id: 'mod-cf',
    serverId: 'server-1',
    sourceType: 'workshop',
    loadTarget: 'client_server',
    workshopId: '1559212036',
    workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036',
    folderName: '@CF',
    name: 'CF',
    sizeBytes: 5 * 1024 * 1024,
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

const cf = makeMod({});
const local = makeMod({
  id: 'mod-local',
  name: 'Server Scripts',
  sourceType: 'local',
  workshopId: null,
  workshopUrl: null,
  folderName: '',
  sizeBytes: null,
  syncStatus: 'local',
  loadOrder: 1,
});

function renderTable(overrides: Partial<Props> = {}) {
  const mods = overrides.mods ?? [cf, local];
  const { result } = renderHook(() =>
    useSortableList({ items: mods, getId: m => m.id, disabled: true, onReorder: vi.fn() }),
  );
  const props: Props = {
    visibleColumns: DEFAULT_MOD_COLUMNS.filter(c => c.isVisible),
    sortState: DEFAULT_SORT_STATE,
    onSort: vi.fn(),
    mods,
    totalMods: mods.length,
    hasAnyMods: mods.length > 0,
    isServerLocked: false,
    canReorder: true,
    sortable: result.current,
    onToggleEnabled: vi.fn(),
    onEdit: vi.fn(),
    onMarkSynced: vi.fn(),
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    onDelete: vi.fn(),
    onOpenAddModal: vi.fn(),
    ...overrides,
  };
  render(<ModsTable {...props} />);
  return props;
}

const table = () => screen.getByRole('region', { name: 'Server mods inventory' });

describe('ModsTable', () => {
  it('renders a header for each visible column in order', () => {
    renderTable();

    const names = within(table())
      .getAllByRole('columnheader')
      .map(h => h.textContent);
    expect(names).toEqual([
      'Order',
      'Mod',
      '@Folder',
      'Target',
      'Size',
      'Sync Status',
      'Enabled',
      'Actions',
    ]);
  });

  it('omits columns that are not visible', () => {
    renderTable({
      visibleColumns: DEFAULT_MOD_COLUMNS.filter(c => c.id === 'mod' || c.id === 'actions'),
    });

    expect(within(table()).getAllByRole('columnheader')).toHaveLength(2);
    expect(within(table()).queryByRole('columnheader', { name: 'Size' })).not.toBeInTheDocument();
  });

  it('renders a row per mod with its cells', () => {
    renderTable();

    const t = within(table());
    expect(t.getByText('CF')).toBeInTheDocument();
    expect(t.getByText('Server Scripts')).toBeInTheDocument();
    expect(t.getByText('5.0 MB')).toBeInTheDocument();
    expect(t.getByText('Missing @folder')).toBeInTheDocument();
    expect(t.getByText('Local directory mod')).toBeInTheDocument();
    expect(t.getByText('Workshop #1559212036')).toBeInTheDocument();
  });

  it('calls onSort with the column sort key and marks the sorted header', () => {
    const props = renderTable({ sortState: { key: 'sizeBytes', direction: 'asc' } });

    const sizeHeader = within(table()).getByRole('columnheader', { name: 'Size' });
    expect(sizeHeader).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(within(sizeHeader).getByRole('button'));

    expect(props.onSort).toHaveBeenCalledWith('sizeBytes');
  });

  it('does not make unsortable headers clickable', () => {
    renderTable();

    const folderHeader = within(table()).getByRole('columnheader', { name: '@Folder' });
    expect(within(folderHeader).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows "No mods configured" with an add button when there are no mods at all', () => {
    const props = renderTable({ mods: [], totalMods: 0, hasAnyMods: false });

    expect(screen.getByText('No mods configured')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Add Steam Workshop items, collections, or local mods to build your server load order.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Mod' }));
    expect(props.onOpenAddModal).toHaveBeenCalledTimes(1);
  });

  it('disables the empty-state add button when the server is locked', () => {
    renderTable({ mods: [], totalMods: 0, hasAnyMods: false, isServerLocked: true });

    expect(screen.getByRole('button', { name: 'Add Mod' })).toBeDisabled();
  });

  it('shows "No matching mods" without an add button when filters hide every mod', () => {
    renderTable({ mods: [], totalMods: 2, hasAnyMods: true });

    expect(screen.getByText('No matching mods')).toBeInTheDocument();
    expect(
      screen.getByText('Try clearing your search query or status filters.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Mod' })).not.toBeInTheDocument();
  });

  it('disables toggles and reorder handles when the server is locked and reorder is off', () => {
    renderTable({ isServerLocked: true, canReorder: false });

    expect(screen.getByRole('switch', { name: 'Enable CF' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reorder CF' })).toBeDisabled();
  });

  it('enables toggles and reorder handles on an unlocked server', () => {
    renderTable();

    expect(screen.getByRole('switch', { name: 'Enable CF' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reorder CF' })).toBeEnabled();
  });

  it('calls onToggleEnabled with the mod and the new state', () => {
    const props = renderTable();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable CF' }));

    expect(props.onToggleEnabled).toHaveBeenCalledWith(cf, false);
  });

  it('calls the row action callbacks with the row mod from its menu', async () => {
    const props = renderTable();
    const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Actions for CF' }));

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(props.onEdit).toHaveBeenCalledWith(cf);

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as synced' }));
    expect(props.onMarkSynced).toHaveBeenCalledWith(cf);

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(props.onDelete).toHaveBeenCalledWith(cf);
  });

  it('calls onDownload and onVerify with the row mod from the workshop row menu', async () => {
    const props = renderTable({
      isWorkshopReady: true,
      onDownload: vi.fn(),
      onVerify: vi.fn(),
    });
    const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Actions for CF' }));

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Download / Update' }));
    expect(props.onDownload).toHaveBeenCalledExactlyOnceWith(cf);

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Verify files' }));
    expect(props.onVerify).toHaveBeenCalledExactlyOnceWith(cf);
  });

  it('offers no download or verify action when the callbacks are not provided', async () => {
    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for CF' }));
    await screen.findByRole('menuitem', { name: 'Edit' });

    expect(screen.queryByRole('menuitem', { name: 'Download / Update' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Verify files' })).not.toBeInTheDocument();
  });

  it('calls onMoveDown for the first row and onMoveUp for the last row', async () => {
    const props = renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for CF' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move down' }));
    expect(props.onMoveDown).toHaveBeenCalledWith(cf);

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Server Scripts' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move up' }));
    expect(props.onMoveUp).toHaveBeenCalledWith(local);
  });

  it('disables move up on the first row and move down on the last row using totalMods', async () => {
    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for CF' }));
    expect(await screen.findByRole('menuitem', { name: 'Move up' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Move down' })).toBeEnabled();
  });

  it('offers mark as synced only for workshop mods', async () => {
    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Server Scripts' }));

    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Mark as synced' })).not.toBeInTheDocument();
  });
});
