// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { pack } from '../__fixtures__/world';

import { MapControlsBar } from './MapControlsBar';

import '@aegis/module-api/web/testing';

const layers = [
  { id: 'sat', label: 'Satellite' },
  { id: 'topo', label: 'Topographic' },
];

function setup(over: Partial<React.ComponentProps<typeof MapControlsBar>> = {}) {
  const props = {
    layers,
    activeLayerId: 'sat',
    onSelectLayer: vi.fn(),
    showGrid: true,
    onToggleGrid: vi.fn(),
    hasLandmarks: true,
    showLandmarks: false,
    onToggleLandmarks: vi.fn(),
    measuring: false,
    onToggleMeasure: vi.fn(),
    onResetView: vi.fn(),
    ...over,
  };
  render(<MapControlsBar {...props} />);
  return props;
}

const pressed = (name: string | RegExp) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('MapControlsBar', () => {
  it('exposes aria-pressed on the grid, landmarks and measure toggles', () => {
    setup({ showGrid: true, showLandmarks: false, measuring: true });
    expect(pressed('1 km')).toBe('true');
    expect(pressed('Labels')).toBe('false');
    expect(pressed('Measure')).toBe('true');
  });

  it('marks only the active layer as pressed and selects another', () => {
    const props = setup();
    expect(pressed('Satellite')).toBe('true');
    expect(pressed('Topographic')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Topographic' }));
    expect(props.onSelectLayer).toHaveBeenCalledWith('topo');
  });

  it('shows no layer switcher for a single layer', () => {
    setup({ layers: pack().layers });
    expect(screen.queryByRole('button', { name: 'Satellite' })).not.toBeInTheDocument();
  });

  it('hides the landmarks toggle without landmarks', () => {
    setup({ hasLandmarks: false });
    expect(screen.queryByRole('button', { name: 'Labels' })).not.toBeInTheDocument();
  });

  it('fires the toggles and the reset-view button', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: '1 km' }));
    fireEvent.click(screen.getByRole('button', { name: 'Labels' }));
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset map view' }));
    expect(props.onToggleGrid).toHaveBeenCalledTimes(1);
    expect(props.onToggleLandmarks).toHaveBeenCalledTimes(1);
    expect(props.onToggleMeasure).toHaveBeenCalledTimes(1);
    expect(props.onResetView).toHaveBeenCalledTimes(1);
  });
});
