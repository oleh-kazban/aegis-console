// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LootFilters } from './LootFilters';

import '@aegis/module-api/web/testing';

function setup(over: Partial<React.ComponentProps<typeof LootFilters>> = {}) {
  const props = {
    categories: ['food'],
    usages: ['Farm'],
    zeroSpawnItems: 4,
    zoneCount: 2,
    categoryFilter: 'all',
    usageFilter: 'all',
    zeroSpawnOnly: false,
    displayMode: 'both' as const,
    showZones: true,
    onCategoryChange: vi.fn(),
    onUsageChange: vi.fn(),
    onZeroSpawnToggle: vi.fn(),
    onDisplayModeChange: vi.fn(),
    onZonesToggle: vi.fn(),
    ...over,
  };
  render(<LootFilters {...props} />);
  return props;
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('LootFilters', () => {
  it('marks only the active display mode as pressed', () => {
    setup({ displayMode: 'heatmap' });
    expect(pressed('Heat + Pins')).toBe('false');
    expect(pressed('Heatmap')).toBe('true');
    expect(pressed('Pins')).toBe('false');
  });

  it('changes the display mode on click', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Pins' }));
    expect(props.onDisplayModeChange).toHaveBeenCalledWith('pins');
  });

  it.each([true, false])('exposes the zero-spawn toggle state %s', state => {
    setup({ zeroSpawnOnly: state });
    expect(pressed('4 zero-spawn items')).toBe(String(state));
  });

  it.each([true, false])('exposes the gas zones toggle state %s', state => {
    setup({ showZones: state });
    expect(pressed('Gas zones (2)')).toBe(String(state));
  });

  it('fires the zero-spawn and zones toggles', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: '4 zero-spawn items' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gas zones (2)' }));
    expect(props.onZeroSpawnToggle).toHaveBeenCalledTimes(1);
    expect(props.onZonesToggle).toHaveBeenCalledTimes(1);
  });

  it('hides the zero-spawn toggle when there are no zero-spawn items', () => {
    setup({ zeroSpawnItems: 0 });
    expect(screen.queryByText(/zero-spawn/)).not.toBeInTheDocument();
  });

  it('hides the zones toggle when there are no zones', () => {
    setup({ zoneCount: 0 });
    expect(screen.queryByText(/Gas zones/)).not.toBeInTheDocument();
  });

  it('labels the category and usage selects', () => {
    setup();
    expect(screen.getByLabelText('Category filter')).toBeInTheDocument();
    expect(screen.getByLabelText('Usage filter')).toBeInTheDocument();
  });

  it('reports the chosen category and usage', () => {
    const props = setup();
    fireEvent.click(screen.getByLabelText('Category filter'));
    fireEvent.click(screen.getByRole('option', { name: 'food' }));
    fireEvent.click(screen.getByLabelText('Usage filter'));
    fireEvent.click(screen.getByRole('option', { name: 'Farm' }));
    expect(props.onCategoryChange).toHaveBeenCalledWith('food');
    expect(props.onUsageChange).toHaveBeenCalledWith('Farm');
  });
});
