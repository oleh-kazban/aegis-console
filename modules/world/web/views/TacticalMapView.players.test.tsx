// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasProps, resetCanvas } from '../__fixtures__/canvas-state';
import { mockServer, mockWorldApi, renderView } from '../__fixtures__/view-harness';
import { pack, player, tactical } from '../__fixtures__/world';

import { TacticalMapView } from './TacticalMapView';

import '@aegis/module-api/web/testing';

vi.mock('@aegis/module-api/web', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/module-api/web')>()),
  useActiveServer: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));
vi.mock('../components/DayZMapCanvas', async () => {
  const { CanvasStub } = await import('../__fixtures__/canvas-stub');
  return { DayZMapCanvas: CanvasStub };
});

const alpha = pack();
const event = {
  id: 'e1',
  type: 'kill' as const,
  timestamp: null,
  x: 1,
  z: 2,
  playerName: 'A',
  otherPlayerName: null,
  weapon: null,
  distance: null,
};

const open = async (over = {}, extra: { players?: ReturnType<typeof player>[] } = {}) => {
  const api = mockWorldApi({
    packs: [alpha],
    tactical: tactical({
      matchedMapId: 'alpha',
      players: extra.players ?? [
        player({
          id: 'p1',
          name: 'Survivor One',
          x: 10.4,
          z: 20.6,
          health: 80.4,
          bleedingSources: 2,
          unconscious: true,
          vehicleType: 'Truck',
          itemInHands: 'Axe',
        }),
        player({ id: 'p2', name: 'Bandit', x: 5, z: 6, online: false }),
      ],
      events: [event],
      ...over,
    }),
  });
  renderView(<TacticalMapView />);
  await screen.findByText('Survivor One');
  return api;
};

beforeEach(() => {
  mockServer();
  resetCanvas();
});
afterEach(() => vi.restoreAllMocks());

describe('TacticalMapView players card', () => {
  it('shows a player row with rounded position, vitals, vehicle and item', async () => {
    await open();
    const row = screen.getByRole('button', { name: /Survivor One/ });
    expect(row).toHaveTextContent('10, 21 · HP 80 · Bleed ×2 · KO');
    expect(row).toHaveTextContent('Truck · Axe');
    expect(screen.getByRole('button', { name: /Bandit/ })).toHaveTextContent('5, 6');
  });

  it('shows the player count in the card title and passes players and overlays to the map', async () => {
    await open();
    expect(screen.getByText('Players (2)')).toBeInTheDocument();
    expect(canvasProps.current?.players).toHaveLength(2);
  });

  it.each([
    ['telemetry', 'Live telemetry snapshot'],
    ['adm', 'Parsed from latest ADM log'],
    ['none', 'No player positions recorded yet'],
  ] as const)('labels the %s source', async (source, label) => {
    await open({ source });
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('filters players by name or id, case-insensitively', async () => {
    await open();
    const search = screen.getByPlaceholderText('Search player name or ID...');
    fireEvent.change(search, { target: { value: 'BAND' } });
    expect(screen.queryByRole('button', { name: /Survivor One/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bandit/ })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'p1' } });
    expect(screen.getByRole('button', { name: /Survivor One/ })).toBeInTheDocument();
  });

  it('shows an empty message when nobody matches', async () => {
    await open();
    fireEvent.change(screen.getByPlaceholderText('Search player name or ID...'), {
      target: { value: 'zzz' },
    });
    expect(screen.getByText(/No player positions found/)).toBeInTheDocument();
  });

  it('selects a player: pressed row, telemetry panel and a map focus target', async () => {
    await open();
    const row = screen.getByRole('button', { name: /Survivor One/ });
    expect(row).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Center on player' })).toBeInTheDocument();
    expect(canvasProps.current?.focusTarget).toMatchObject({ x: 10.4, z: 20.6 });
  });

  it('re-centres from the panel and closes it', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Survivor One/ }));
    const first = canvasProps.current?.focusTarget;
    vi.spyOn(Date, 'now').mockReturnValue((first?.key ?? 0) + 5);
    fireEvent.click(screen.getByRole('button', { name: 'Center on player' }));
    expect(canvasProps.current?.focusTarget?.key).toBe((first?.key ?? 0) + 5);
    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    expect(screen.queryByRole('button', { name: 'Center on player' })).not.toBeInTheDocument();
  });

  it('selects a player when the map reports a marker click', async () => {
    await open();
    canvasProps.current?.onSelectPlayer?.('p2');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Close inspector' })).toBeInTheDocument(),
    );
  });

  it('toggles combat events on the map', async () => {
    await open();
    expect(screen.getByText('Combat & death events (1)')).toBeInTheDocument();
    expect(canvasProps.current?.events).toHaveLength(1);
    const toggle = screen.getByRole('button', { name: 'Shown' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Hidden' })).toHaveAttribute('aria-pressed', 'false');
    expect(canvasProps.current?.events).toEqual([]);
  });

  it('refetches the tactical data from the refresh button', async () => {
    const api = await open();
    expect(api.tactical).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(api.tactical).toHaveBeenCalledTimes(2));
  });
});

describe('TacticalMapView without a server', () => {
  it('shows the empty-servers state', () => {
    mockServer(null);
    mockWorldApi();
    renderView(<TacticalMapView />);
    expect(screen.getByRole('heading', { name: 'Tactical Map' })).toBeInTheDocument();
    expect(screen.queryByTestId('map-canvas-stub')).not.toBeInTheDocument();
  });

  it('sends the user to server settings from the add-server button', () => {
    mockServer(null);
    mockWorldApi();
    renderView(<TacticalMapView />);
    fireEvent.click(screen.getByRole('button', { name: /add/i }));
    expect(navigate).toHaveBeenCalledWith({ to: '/settings/server' });
  });

  it('shows a skeleton while the active server loads', () => {
    mockServer(null, { isLoading: true });
    mockWorldApi();
    const { container } = renderView(<TacticalMapView />);
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Tactical Map' })).not.toBeInTheDocument();
  });
});
