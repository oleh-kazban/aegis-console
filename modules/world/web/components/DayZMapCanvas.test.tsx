// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { showToast } from '@aegis/ui';

import { pack, player } from '../__fixtures__/world';
import { dayzToLatLng } from '../dayz-crs';

import { renderEvents } from './map-layers/event-layer';
import { renderGrid } from './map-layers/grid-layer';
import { renderLandmarks } from './map-layers/landmark-layer';
import { renderLoot } from './map-layers/loot-layer';
import { renderMeasure } from './map-layers/measure-layer';
import { renderPlayers } from './map-layers/player-layer';
import { renderOverlays, renderZones } from './map-layers/zone-overlay-layer';
import { DayZMapCanvas } from './DayZMapCanvas';
import { useLeafletMap } from './useLeafletMap';

import '@aegis/module-api/web/testing';

vi.mock('./useLeafletMap', () => ({ useLeafletMap: vi.fn() }));
vi.mock('./map-layers/event-layer', () => ({ renderEvents: vi.fn() }));
vi.mock('./map-layers/grid-layer', () => ({ renderGrid: vi.fn() }));
vi.mock('./map-layers/landmark-layer', () => ({ renderLandmarks: vi.fn() }));
vi.mock('./map-layers/loot-layer', () => ({ renderLoot: vi.fn() }));
vi.mock('./map-layers/measure-layer', () => ({ renderMeasure: vi.fn() }));
vi.mock('./map-layers/player-layer', () => ({ renderPlayers: vi.fn() }));
vi.mock('./map-layers/zone-overlay-layer', () => ({
  renderOverlays: vi.fn(),
  renderZones: vi.fn(),
}));

const map = { flyTo: vi.fn(), setView: vi.fn(), getZoom: vi.fn(() => 1) };
const ctx = { map };
const coverZoomRef = { current: 2 };
let clickAt: (c: { x: number; z: number }) => void;
let cursor: { x: number; z: number } | null;

const lm = { id: 'l1', name: 'Town', type: 'City', x: 1, z: 2 };
const layers = [
  { id: 'sat', label: 'Satellite' },
  { id: 'topo', label: 'Topographic', default: true },
];

beforeEach(() => {
  cursor = null;
  vi.mocked(useLeafletMap).mockImplementation(({ onCoordsClick }) => {
    clickAt = onCoordsClick;
    return { ctx: ctx as never, currentZoom: 3, cursorCoords: cursor, coverZoomRef };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const lastLayerId = () => vi.mocked(useLeafletMap).mock.calls.at(-1)?.[0].activeLayerId;
const click = (x: number, z: number) => act(() => clickAt({ x, z }));

describe('DayZMapCanvas layers and toggles', () => {
  it('starts on the pack default layer, falling back to the first layer', () => {
    render(<DayZMapCanvas pack={pack({ layers })} />);
    expect(lastLayerId()).toBe('topo');
    render(
      <DayZMapCanvas
        pack={pack({
          layers: [
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ],
        })}
      />,
    );
    expect(lastLayerId()).toBe('a');
  });

  it('switches the active layer', () => {
    render(<DayZMapCanvas pack={pack({ layers })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Satellite' }));
    expect(lastLayerId()).toBe('sat');
  });

  it('draws the grid and toggles it off', () => {
    render(<DayZMapCanvas pack={pack()} />);
    expect(renderGrid).toHaveBeenLastCalledWith(
      ctx,
      { worldSizeMeters: 15360, tileSize: 256 },
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: '1 km' }));
    expect(renderGrid).toHaveBeenLastCalledWith(ctx, expect.anything(), false);
  });

  it('draws landmarks at the current zoom and hides them when toggled off', () => {
    render(<DayZMapCanvas pack={pack()} landmarks={[lm]} />);
    expect(renderLandmarks).toHaveBeenLastCalledWith(ctx, expect.anything(), [lm], 3);
    fireEvent.click(screen.getByRole('button', { name: 'Labels' }));
    expect(renderLandmarks).toHaveBeenLastCalledWith(ctx, expect.anything(), [], 3);
  });

  it('passes loot, zones, events and overlays to their renderers', () => {
    const zones = [{ name: 'Z', type: 'gas', x: 1, z: 1, radius: 5 }];
    render(
      <DayZMapCanvas
        pack={pack()}
        lootPoints={[]}
        lootDisplayMode="pins"
        zones={zones}
        events={[]}
      />,
    );
    expect(renderZones).toHaveBeenLastCalledWith(
      ctx,
      expect.anything(),
      zones,
      expect.any(Function),
    );
    expect(renderLoot).toHaveBeenLastCalledWith(
      ctx,
      expect.anything(),
      [],
      expect.objectContaining({ mode: 'pins' }),
    );
    expect(renderEvents).toHaveBeenLastCalledWith(ctx, expect.anything(), [], expect.any(Function));
    expect(renderOverlays).toHaveBeenLastCalledWith(
      ctx,
      expect.anything(),
      [],
      expect.objectContaining({ enabled: {} }),
    );
  });

  it('shows the footer only with players or overlays', () => {
    const { rerender } = render(<DayZMapCanvas pack={pack()} />);
    expect(screen.queryByRole('button', { name: /^Players/ })).not.toBeInTheDocument();
    rerender(<DayZMapCanvas pack={pack()} players={[player()]} />);
    expect(screen.getByRole('button', { name: 'Players (1)' })).toBeInTheDocument();
  });

  it('hides the players from the map when the players toggle is off', () => {
    const players = [player()];
    render(<DayZMapCanvas pack={pack()} players={players} />);
    expect(renderPlayers).toHaveBeenLastCalledWith(
      ctx,
      expect.anything(),
      players,
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Players (1)' }));
    expect(renderPlayers).toHaveBeenLastCalledWith(ctx, expect.anything(), [], expect.anything());
  });

  it('reports a player selected on the map to the latest callback', () => {
    const first = vi.fn();
    const second = vi.fn();
    const players = [player()];
    const { rerender } = render(
      <DayZMapCanvas pack={pack()} players={players} onSelectPlayer={first} />,
    );
    rerender(<DayZMapCanvas pack={pack()} players={players} onSelectPlayer={second} />);
    vi.mocked(renderPlayers).mock.lastCall?.[3].onSelect('p1');
    expect(second).toHaveBeenCalledWith('p1');
    expect(first).not.toHaveBeenCalled();
  });

  it('enables an overlay layer from the footer', () => {
    const overlay = {
      id: 'ai',
      label: 'AI',
      color: '#f00',
      count: 1,
      polylines: [],
      circles: [],
      markers: [],
    };
    render(<DayZMapCanvas pack={pack()} overlays={[overlay]} />);
    fireEvent.click(screen.getByRole('button', { name: 'AI (1)' }));
    expect(renderOverlays).toHaveBeenLastCalledWith(
      ctx,
      expect.anything(),
      [overlay],
      expect.objectContaining({ enabled: { ai: true } }),
    );
  });

  it('shows the cursor coordinates', () => {
    cursor = { x: 5, z: 6 };
    render(<DayZMapCanvas pack={pack()} />);
    expect(screen.getByText('X: 5 · Z: 6')).toBeInTheDocument();
  });
});

describe('DayZMapCanvas camera', () => {
  it('flies to the focus target, never zooming out below 3.5 and never beyond max zoom', () => {
    const { rerender } = render(
      <DayZMapCanvas pack={pack({ maxZoom: 6 })} focusTarget={{ x: 100, z: 200, key: 1 }} />,
    );
    const expected = dayzToLatLng(100, 200, 15360, 256);
    expect(map.flyTo).toHaveBeenLastCalledWith(expected, 3.5, { duration: 0.6 });
    map.getZoom.mockReturnValueOnce(5);
    rerender(
      <DayZMapCanvas pack={pack({ maxZoom: 6 })} focusTarget={{ x: 100, z: 200, key: 2 }} />,
    );
    expect(map.flyTo).toHaveBeenLastCalledWith(expected, 5, { duration: 0.6 });
  });

  it('caps the focus zoom at the pack max zoom', () => {
    render(<DayZMapCanvas pack={pack({ maxZoom: 3 })} focusTarget={{ x: 1, z: 1, key: 1 }} />);
    expect(map.flyTo).toHaveBeenLastCalledWith(expect.anything(), 3, expect.anything());
  });

  it('does not fly without a focus target', () => {
    render(<DayZMapCanvas pack={pack()} />);
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('resets the view to the map centre at the cover zoom', () => {
    render(<DayZMapCanvas pack={pack()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset map view' }));
    expect(map.setView).toHaveBeenCalledWith([-128, 128], 2, { animate: true });
  });
});

describe('DayZMapCanvas measuring', () => {
  const measured = () => vi.mocked(renderMeasure).mock.lastCall?.[2];

  it('collects two points, then starts over on the third click', () => {
    render(<DayZMapCanvas pack={pack()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    click(1, 1);
    expect(measured()).toEqual([{ x: 1, z: 1 }]);
    click(2, 2);
    expect(measured()).toEqual([
      { x: 1, z: 1 },
      { x: 2, z: 2 },
    ]);
    click(3, 3);
    expect(measured()).toEqual([{ x: 3, z: 3 }]);
  });

  it('clears the points when measuring is switched off and does not copy while measuring', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<DayZMapCanvas pack={pack()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    click(1, 1);
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    expect(measured()).toEqual([]);
  });
});

describe('DayZMapCanvas click to copy', () => {
  let toastError: MockInstance<typeof showToast.error>;
  beforeEach(() => {
    toastError = vi.spyOn(showToast, 'error').mockReturnValue('t');
    vi.useFakeTimers();
  });

  it('copies "x, z" and shows Copied for 1.6 s', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<DayZMapCanvas pack={pack()} />);
    await act(async () => clickAt({ x: 12, z: 34 }));
    expect(writeText).toHaveBeenCalledWith('12, 34');
    expect(screen.getByText('Copied')).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1599));
    expect(screen.getByText('Copied')).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('restarts the timer on a second copy', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<DayZMapCanvas pack={pack()} />);
    await act(async () => clickAt({ x: 1, z: 1 }));
    act(() => void vi.advanceTimersByTime(1000));
    await act(async () => clickAt({ x: 2, z: 2 }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByText('Copied')).toBeInTheDocument();
  });

  it('raises a red toast with the coordinates when the clipboard rejects', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    render(<DayZMapCanvas pack={pack()} />);
    await act(async () => clickAt({ x: 12, z: 34 }));
    expect(toastError).toHaveBeenCalledWith('Could not copy', '12, 34', undefined);
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('raises a red toast when there is no clipboard (insecure context)', async () => {
    vi.stubGlobal('navigator', {});
    render(<DayZMapCanvas pack={pack()} />);
    await act(async () => clickAt({ x: 7, z: 8 }));
    expect(toastError).toHaveBeenCalledWith('Could not copy', '7, 8', undefined);
  });

  it('clears the copy timer on unmount', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const { unmount } = render(<DayZMapCanvas pack={pack()} />);
    await act(async () => clickAt({ x: 1, z: 1 }));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('DayZMapCanvas without a map yet', () => {
  it('renders no layers while the map context is missing', () => {
    vi.mocked(useLeafletMap).mockReturnValue({
      ctx: null,
      currentZoom: 0,
      cursorCoords: null,
      coverZoomRef,
    });
    render(<DayZMapCanvas pack={pack()} focusTarget={{ x: 1, z: 1, key: 1 }} />);
    expect(renderGrid).not.toHaveBeenCalled();
    expect(map.flyTo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset map view' }));
    expect(map.setView).not.toHaveBeenCalled();
  });
});
