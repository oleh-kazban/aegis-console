// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { item } from '../../__fixtures__/world';

import { LootItemList } from './LootItemList';

import '@aegis/module-api/web/testing';

function setup(over: Partial<React.ComponentProps<typeof LootItemList>> = {}) {
  const props = {
    hasMissionFiles: true,
    filteredItems: [item({ name: 'Apple' }), item({ name: 'Pear' })],
    matchingBuildings: 7,
    itemSearch: '',
    selectedItem: null,
    onItemSearchChange: vi.fn(),
    onSelectItem: vi.fn(),
    ...over,
  };
  render(<LootItemList {...props} />);
  return props;
}

describe('LootItemList', () => {
  it('shows the matching building count as the subtitle', () => {
    setup();
    expect(screen.getByText('7 matching buildings on map')).toBeInTheDocument();
  });

  it('reports typed search text', () => {
    const props = setup();
    fireEvent.change(screen.getByPlaceholderText(/Search item/), { target: { value: 'ap' } });
    expect(props.onItemSearchChange).toHaveBeenCalledWith('ap');
  });

  it('marks only the selected item as pressed', () => {
    const apple = item({ name: 'Apple' });
    setup({ filteredItems: [apple, item({ name: 'Pear' })], selectedItem: apple });
    expect(screen.getByRole('button', { name: /^Apple/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Pear/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('selects an unselected item by name', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Pear/ }));
    expect(props.onSelectItem).toHaveBeenCalledWith('Pear');
  });

  it('deselects the item when the pressed row is clicked', () => {
    const apple = item({ name: 'Apple' });
    const props = setup({ filteredItems: [apple], selectedItem: apple });
    fireEvent.click(screen.getByRole('button', { name: /^Apple/ }));
    expect(props.onSelectItem).toHaveBeenCalledWith(null);
  });

  it('clears the selection with the clear button', () => {
    const apple = item({ name: 'Apple', usages: [], tiers: [] });
    const props = setup({ filteredItems: [apple], selectedItem: apple });
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected item' }));
    expect(props.onSelectItem).toHaveBeenCalledWith(null);
    expect(screen.getAllByText('No usage tags').length).toBeGreaterThan(0);
  });

  it('shows no clear button without a selection', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Clear selected item' })).not.toBeInTheDocument();
  });

  it('lists usages and tiers of an item', () => {
    setup({ filteredItems: [item({ usages: ['Farm', 'Town'], tiers: ['Tier1', 'Tier2'] })] });
    expect(screen.getByText('Farm, Town · Tier1, Tier2')).toBeInTheDocument();
  });

  it('shows the matching-filters empty state when mission files exist', () => {
    setup({ filteredItems: [], hasMissionFiles: true });
    expect(screen.getByText('No items match the current filters.')).toBeInTheDocument();
  });

  it('shows the missing-mission-files empty state without mission files', () => {
    setup({ filteredItems: [], hasMissionFiles: false });
    expect(screen.getByText(/No mission Central Economy files/)).toBeInTheDocument();
  });

  it('shows no "showing" hint at exactly 250 matches', () => {
    setup({ filteredItems: Array.from({ length: 250 }, (_, i) => item({ name: `Item${i}` })) });
    expect(screen.getAllByRole('listitem')).toHaveLength(250);
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });

  it('lists 250 rows and shows the hint when more than 250 match', () => {
    setup({ filteredItems: Array.from({ length: 251 }, (_, i) => item({ name: `Item${i}` })) });
    expect(screen.getAllByRole('listitem')).toHaveLength(250);
    expect(screen.getByText(/Showing 250 of 251 items/)).toBeInTheDocument();
  });
});
