// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import i18n from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MapOverlayLayerDto } from '../../contracts';

import { MapFooterBar } from './MapFooterBar';

import '@aegis/module-api/web/testing';

const layer = (over: Partial<MapOverlayLayerDto> = {}): MapOverlayLayerDto => ({
  id: 'ai',
  label: 'AI Patrols',
  labelKey: 'aiPatrols',
  color: '#ff0000',
  count: 2,
  polylines: [],
  circles: [],
  markers: [],
  ...over,
});

function setup(over: Partial<React.ComponentProps<typeof MapFooterBar>> = {}) {
  const props = {
    overlays: [layer()],
    playerCount: 5,
    showPlayers: true,
    onTogglePlayers: vi.fn(),
    enabledOverlays: {},
    onToggleOverlay: vi.fn(),
    ...over,
  };
  render(<MapFooterBar {...props} />);
  return props;
}

afterEach(() => i18n.changeLanguage('en-US'));

describe('MapFooterBar', () => {
  it('exposes the players toggle state and fires it', () => {
    const props = setup({ showPlayers: false });
    const button = screen.getByRole('button', { name: 'Players (5)' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(props.onTogglePlayers).toHaveBeenCalledTimes(1);
  });

  it('exposes overlay toggle state with a translated label and count', () => {
    const props = setup({ enabledOverlays: { ai: true } });
    const button = screen.getByRole('button', { name: 'AI Patrols (2)' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(props.onToggleOverlay).toHaveBeenCalledWith('ai');
  });

  it('translates the overlay label to Ukrainian', async () => {
    await i18n.changeLanguage('uk-UA');
    setup();
    expect(screen.queryByRole('button', { name: 'AI Patrols (2)' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\(2\)$/ })).toBeInTheDocument();
  });

  it('shows the legend only for an enabled overlay with legend items', () => {
    const legend = [
      { label: 'Camp', labelKey: 'aiPatrolN', labelIndex: 2, color: '#00ff00', count: 4 },
    ];
    setup({ overlays: [layer({ legend })], enabledOverlays: { ai: true } });
    expect(screen.getByText('AI Patrol #2 (4)')).toBeInTheDocument();
  });

  it('hides the legend when the overlay is off or has no legend', () => {
    const legend = [{ label: 'Camp', color: '#00ff00', count: 4 }];
    setup({ overlays: [layer({ legend })], enabledOverlays: {} });
    expect(screen.queryByText('Camp (4)')).not.toBeInTheDocument();
  });

  it('shows no legend for an enabled overlay with an empty legend', () => {
    setup({ overlays: [layer({ legend: [] })], enabledOverlays: { ai: true } });
    expect(screen.queryByText('AI Patrols:')).not.toBeInTheDocument();
  });
});
