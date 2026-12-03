import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_MOD_COLUMNS } from '../mods.columns';

import { ModsToolbar } from './ModsToolbar';

type Props = Parameters<typeof ModsToolbar>[0];

function renderToolbar(overrides: Partial<Props> = {}) {
  const props: Props = {
    searchQuery: '',
    onSearchChange: vi.fn(),
    statusFilter: 'all',
    onStatusFilterChange: vi.fn(),
    targetFilter: 'all',
    onTargetFilterChange: vi.fn(),
    columns: DEFAULT_MOD_COLUMNS,
    onColumnVisibilityChange: vi.fn(),
    onColumnsReorder: vi.fn(),
    onResetColumns: vi.fn(),
    onShowAllColumns: vi.fn(),
    ...overrides,
  };
  render(<ModsToolbar {...props} />);
  return props;
}

describe('ModsToolbar', () => {
  it('shows the search value with its placeholder', () => {
    renderToolbar({ searchQuery: 'cf' });

    const input = screen.getByLabelText('Filter mods');
    expect(input).toHaveValue('cf');
    expect(input).toHaveAttribute('placeholder', 'Search by mod name, @folder, or Workshop ID...');
  });

  it('reports search input changes', () => {
    const props = renderToolbar();

    fireEvent.change(screen.getByLabelText('Filter mods'), { target: { value: 'dabs' } });

    expect(props.onSearchChange).toHaveBeenCalledWith('dabs');
  });

  it('lists the sync status options and reports a selection', async () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByLabelText('Filter by sync status'));
    for (const name of ['All sync statuses', 'Up to date', 'Not synced', 'Local']) {
      expect(await screen.findByRole('option', { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('option', { name: 'Update available' }));

    expect(props.onStatusFilterChange).toHaveBeenCalledWith('update_available');
  });

  it('lists the target options and reports a selection', async () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByLabelText('Filter by load target'));
    expect(await screen.findByRole('option', { name: 'All targets' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Client & Server (-mod=)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Server Only (-serverMod=)' }));

    expect(props.onTargetFilterChange).toHaveBeenCalledWith('server_only');
  });

  it('exposes the column visibility controls and wires show all and reset', () => {
    const props = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));

    expect(props.onShowAllColumns).toHaveBeenCalledTimes(1);
    expect(props.onResetColumns).toHaveBeenCalledTimes(1);
  });
});
