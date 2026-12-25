// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasProps, resetCanvas } from '../__fixtures__/canvas-state';
import { mockServer, mockWorldApi, renderView } from '../__fixtures__/view-harness';
import { pack, tactical } from '../__fixtures__/world';
import { worldApi } from '../world.queries';

import { TacticalMapView } from './TacticalMapView';

import '@aegis/module-api/web/testing';

vi.mock('@aegis/module-api/web', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/module-api/web')>()),
  useActiveServer: vi.fn(),
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => vi.fn(),
}));
vi.mock('../components/DayZMapCanvas', async () => {
  const { CanvasStub } = await import('../__fixtures__/canvas-stub');
  return { DayZMapCanvas: CanvasStub };
});

const alpha = pack({ id: 'alpha', displayName: 'Alpha Land', worldNames: ['alphaland'] });
const alpha2 = pack({ id: 'alpha-2', displayName: 'Alpha Winter', worldNames: ['AlphaLand'] });
const beta = pack({ id: 'beta', displayName: 'Beta Isle', worldNames: ['betaisle'] });

const NO_MATCH = 'No map pack matches this server';

beforeEach(() => {
  mockServer();
  resetCanvas();
});
afterEach(() => vi.restoreAllMocks());

describe('TacticalMapView pack resolution', () => {
  it('shows a skeleton while the packs and tactical queries are pending', () => {
    const api = mockWorldApi();
    api.list.mockReturnValue(new Promise(() => undefined));
    api.tactical.mockReturnValue(new Promise(() => undefined));
    renderView(<TacticalMapView />);
    expect(screen.getByRole('status', { name: 'Loading the server world' })).toBeInTheDocument();
    expect(screen.queryByTestId('map-canvas-stub')).not.toBeInTheDocument();
  });

  it('warns with an import button and draws no map or players on a non-matching world, with no toast', async () => {
    const api = mockWorldApi({
      packs: [beta],
      tactical: tactical({
        worldName: 'alphaland',
        matchedMapId: null,
        players: [{ ...tacticalPlayer() }],
      }),
    });
    renderView(<TacticalMapView />);

    expect(await screen.findByText(NO_MATCH)).toBeInTheDocument();
    expect(screen.getByText(/\(alphaland\), so players are not drawn/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import Map Pack' })).toBeInTheDocument();
    expect(screen.queryByTestId('map-canvas-stub')).not.toBeInTheDocument();
    expect(canvasProps.current).toBeNull();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('opens the import modal from the mismatch notice', async () => {
    mockWorldApi({ packs: [beta], tactical: tactical({ worldName: 'alphaland' }) });
    renderView(<TacticalMapView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Import Map Pack' }));
    expect(await screen.findByRole('dialog', { name: 'Map Packs' })).toBeInTheDocument();
  });

  it('matches the world name case-insensitively and shows the matched pack with its players', async () => {
    mockWorldApi({
      packs: [beta, alpha2],
      tactical: tactical({
        worldName: 'ALPHALAND',
        matchedMapId: 'alpha-2',
        players: [tacticalPlayer()],
      }),
    });
    renderView(<TacticalMapView />);
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('alpha-2'));
    expect(canvasProps.current?.players).toHaveLength(1);
    expect(screen.queryByText(NO_MATCH)).not.toBeInTheDocument();
  });

  it('does not warn when a compatible pack exists even if the server sent no matched id', async () => {
    mockWorldApi({
      packs: [alpha],
      tactical: tactical({ worldName: 'alphaland', matchedMapId: null }),
    });
    renderView(<TacticalMapView />);
    await waitFor(() =>
      expect(screen.queryByText(NO_MATCH) !== null || canvasProps.current !== null).toBe(true),
    );
    expect(screen.queryByText(NO_MATCH)).not.toBeInTheDocument();
    expect(canvasProps.current?.pack.id).toBe('alpha');
  });

  it('shows the first pack with an info hint when the world is unknown', async () => {
    mockWorldApi({ packs: [beta, alpha], tactical: tactical({ worldName: null }) });
    renderView(<TacticalMapView />);
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('beta'));
    expect(
      screen.getByText(/server world is unknown, so the first installed map pack/),
    ).toBeInTheDocument();
    expect(screen.queryByText(NO_MATCH)).not.toBeInTheDocument();
  });

  it('shows no unknown-world hint when the world is known', async () => {
    mockWorldApi({ packs: [alpha], tactical: tactical({ matchedMapId: 'alpha' }) });
    renderView(<TacticalMapView />);
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('alpha'));
    expect(screen.queryByText(/server world is unknown/)).not.toBeInTheDocument();
  });

  it('shows the empty state with an import button when no packs are installed', async () => {
    mockWorldApi({ packs: [], tactical: tactical({ worldName: 'alphaland' }) });
    renderView(<TacticalMapView />);
    expect(await screen.findByText('No map pack installed')).toBeInTheDocument();
    expect(screen.getByText(/for "alphaland"/)).toBeInTheDocument();
    expect(screen.queryByText(NO_MATCH)).not.toBeInTheDocument();
  });

  it('opens the import modal from the empty state and closes it again', async () => {
    mockWorldApi({ packs: [], tactical: tactical({ worldName: 'alphaland' }) });
    renderView(<TacticalMapView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Import Map Pack' }));
    await screen.findByRole('dialog', { name: 'Map Packs' });
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Map Packs' })).not.toBeInTheDocument(),
    );
  });

  it('names an unknown world in the empty state', async () => {
    mockWorldApi({ packs: [], tactical: tactical({ worldName: null }) });
    renderView(<TacticalMapView />);
    expect(await screen.findByText(/for "unknown world"/)).toBeInTheDocument();
  });

  it('lists only compatible packs in the pack select', async () => {
    mockWorldApi({
      packs: [alpha, beta, alpha2],
      tactical: tactical({ worldName: 'alphaland', matchedMapId: 'alpha' }),
    });
    renderView(<TacticalMapView />);
    fireEvent.click(await screen.findByLabelText('Select map pack'));
    const options = screen.getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual(['Alpha Land', 'Alpha Winter']);
  });

  it('offers a pack that matches the world by id only', async () => {
    const byId = pack({ id: 'alphaland', displayName: 'By Id', worldNames: ['other'] });
    mockWorldApi({
      packs: [byId, beta],
      tactical: tactical({ worldName: 'AlphaLand', matchedMapId: 'alphaland' }),
    });
    renderView(<TacticalMapView />);
    fireEvent.click(await screen.findByLabelText('Select map pack'));
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['By Id']);
  });

  it('remounts the map canvas when another compatible pack is selected', async () => {
    mockWorldApi({
      packs: [alpha, alpha2],
      tactical: tactical({ worldName: 'alphaland', matchedMapId: 'alpha' }),
    });
    renderView(<TacticalMapView />);
    fireEvent.click(await screen.findByLabelText('Select map pack'));
    expect(canvasProps.mounts).toBe(1);
    fireEvent.click(screen.getByRole('option', { name: 'Alpha Winter' }));
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('alpha-2'));
    expect(canvasProps.mounts).toBe(2);
  });

  it('ignores a pack of another world picked through an import', async () => {
    mockWorldApi({
      packs: [alpha, beta],
      tactical: tactical({ worldName: 'alphaland', matchedMapId: 'alpha' }),
    });
    vi.spyOn(worldApi, 'importPack').mockResolvedValue({
      map: beta,
      landmarksCount: 0,
      tilesCount: 1,
    });
    renderView(<TacticalMapView />);
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('alpha'));

    fireEvent.click(screen.getByRole('button', { name: 'Map packs' }));
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
    fireEvent.change(input, {
      target: { files: [new File(['z'], 'beta.zip', { type: 'application/zip' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import Map Pack' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Map Packs' })).not.toBeInTheDocument(),
    );
    expect(canvasProps.current?.pack.id).toBe('alpha');
  });
});

function tacticalPlayer() {
  return {
    id: 'p1',
    name: 'Survivor One',
    x: 1,
    z: 2,
    y: null,
    heading: null,
    online: true,
    lastSeen: null,
    source: 'telemetry' as const,
  };
}
