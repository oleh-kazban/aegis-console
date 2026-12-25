// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasProps, resetCanvas } from '../__fixtures__/canvas-state';
import { mockServer, mockWorldApi, renderView } from '../__fixtures__/view-harness';
import { item, loot, pack, spawn } from '../__fixtures__/world';
import { worldApi } from '../world.queries';

import { LootHeatmapView } from './LootHeatmapView';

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

const alpha = pack({ id: 'alpha', displayName: 'Alpha Land' });
const beta = pack({ id: 'beta', displayName: 'Beta Isle', worldNames: ['betaisle'] });
const MISMATCH = /No installed map pack matches this server/;

const apple = item({ name: 'Apple', usages: ['Farm'], category: 'food' });
const rifle = item({ name: 'M4A1', usages: ['Military'], category: 'weapons', spawnPointCount: 0 });

beforeEach(() => {
  mockServer();
  resetCanvas();
});
afterEach(() => vi.restoreAllMocks());

describe('LootHeatmapView pack states', () => {
  it('shows a skeleton while loading', () => {
    const api = mockWorldApi();
    api.list.mockReturnValue(new Promise(() => undefined));
    api.loot.mockReturnValue(new Promise(() => undefined));
    const { container } = renderView(<LootHeatmapView />);
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    expect(screen.queryByTestId('map-canvas-stub')).not.toBeInTheDocument();
  });

  it('shows the mismatch notice with an import button and no map', async () => {
    const api = mockWorldApi({
      packs: [beta],
      loot: loot({ worldName: 'alphaland', matchedMapId: null }),
    });
    renderView(<LootHeatmapView />);
    expect(await screen.findByText(MISMATCH)).toBeInTheDocument();
    expect(screen.getByText(/\(alphaland\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Import Map Pack' }));
    expect(await screen.findByRole('dialog', { name: 'Map Packs' })).toBeInTheDocument();
    expect(screen.queryByTestId('map-canvas-stub')).not.toBeInTheDocument();
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('shows the first pack with a hint when the world is unknown', async () => {
    mockWorldApi({ packs: [beta, alpha], loot: loot({ worldName: null }) });
    renderView(<LootHeatmapView />);
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('beta'));
    expect(
      screen.getByText(/world is unknown, so the first installed map pack/),
    ).toBeInTheDocument();
  });

  it('shows the empty state with an import button when no packs are installed', async () => {
    mockWorldApi({ packs: [], loot: loot({ worldName: 'alphaland' }) });
    renderView(<LootHeatmapView />);
    expect(await screen.findByText('No map pack installed')).toBeInTheDocument();
    expect(screen.queryByText(MISMATCH)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Import Map Pack' }).length).toBeGreaterThan(0);
  });

  it('shows the matched pack with no unknown-world hint', async () => {
    mockWorldApi({ packs: [alpha, beta], loot: loot({ matchedMapId: 'beta' }) });
    renderView(<LootHeatmapView />);
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('beta'));
    expect(screen.queryByText(/world is unknown/)).not.toBeInTheDocument();
  });

  it('lets the user switch pack, which remounts the canvas', async () => {
    mockWorldApi({ packs: [alpha, beta], loot: loot({ matchedMapId: 'alpha' }) });
    renderView(<LootHeatmapView />);
    fireEvent.click(await screen.findByLabelText('Select map pack'));
    fireEvent.click(screen.getByRole('option', { name: 'Beta Isle' }));
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('beta'));
    expect(canvasProps.mounts).toBe(2);
    expect(screen.queryByText(/world is unknown/)).not.toBeInTheDocument();
  });
});

describe('LootHeatmapView picked pack', () => {
  const SHOWN_MISMATCH = /shown map pack does not match this server’s world \(alphaland\)/;

  const pickSecond = async (second: ReturnType<typeof pack>) => {
    mockWorldApi({ packs: [alpha, second], loot: loot({ matchedMapId: 'alpha' }) });
    renderView(<LootHeatmapView />);
    fireEvent.click(await screen.findByLabelText('Select map pack'));
    fireEvent.click(screen.getByRole('option', { name: second.displayName }));
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe(second.id));
  };

  it('keeps a pack of another world shown, with a mismatch notice', async () => {
    await pickSecond(beta);
    expect(screen.getByText(SHOWN_MISMATCH)).toBeInTheDocument();
    expect(screen.getByTestId('map-canvas-stub')).toBeInTheDocument();
    expect(screen.queryByText(MISMATCH)).not.toBeInTheDocument();
  });

  it.each([
    ['worldNames', pack({ id: 'winter', displayName: 'Winter', worldNames: ['AlphaLand'] })],
    ['id', pack({ id: 'alphaland', displayName: 'By Id', worldNames: ['other'] })],
  ])('shows no notice for a pick compatible by %s', async (_label, second) => {
    await pickSecond(second);
    expect(screen.queryByText(SHOWN_MISMATCH)).not.toBeInTheDocument();
  });
});

describe('LootHeatmapView filtering', () => {
  const open = async () => {
    const api = mockWorldApi({
      packs: [alpha],
      loot: loot({
        matchedMapId: 'alpha',
        items: [apple, rifle],
        categories: ['food', 'weapons'],
        usages: ['Farm', 'Military'],
        spawnPoints: [
          spawn({ group: 'farm', usages: ['Farm'] }),
          spawn({ group: 'mil', usages: ['Military'], categories: ['weapons'] }),
        ],
        zones: [{ name: 'Gas', type: 'gas', x: 1, z: 2, radius: 100 }],
        diagnostics: { typesFilesCount: 1, buildingsCount: 2, zeroSpawnItems: 1 },
      }),
    });
    renderView(<LootHeatmapView />);
    await screen.findByRole('button', { name: /^Apple/ });
    return api;
  };

  it('passes every spawn point and zone to the map initially', async () => {
    await open();
    expect(canvasProps.current?.lootPoints).toHaveLength(2);
    expect(canvasProps.current?.zones).toHaveLength(1);
    expect(canvasProps.current?.lootDisplayMode).toBe('both');
    expect(screen.getByText('2 matching buildings on map')).toBeInTheDocument();
  });

  it('narrows the map to the selected item and clears it on a filter change', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^M4A1/ }));
    expect(canvasProps.current?.lootPoints?.map(p => p.group)).toEqual(['mil']);
    fireEvent.click(screen.getByLabelText('Usage filter'));
    fireEvent.click(screen.getByRole('option', { name: 'Farm' }));
    expect(screen.queryByRole('button', { name: 'Clear selected item' })).not.toBeInTheDocument();
    expect(canvasProps.current?.lootPoints?.map(p => p.group)).toEqual(['farm']);
  });

  it('filters the item list by search and zero-spawn', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: '1 zero-spawn items' }));
    expect(screen.queryByRole('button', { name: /^Apple/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^M4A1/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1 zero-spawn items' }));
    fireEvent.change(screen.getByPlaceholderText(/Search item/), { target: { value: 'app' } });
    expect(screen.queryByRole('button', { name: /^M4A1/ })).not.toBeInTheDocument();
  });

  it('filters by category, which also clears the selected item', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Apple/ }));
    fireEvent.click(screen.getByLabelText('Category filter'));
    fireEvent.click(screen.getByRole('option', { name: 'weapons' }));
    expect(screen.queryByRole('button', { name: 'Clear selected item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Apple/ })).not.toBeInTheDocument();
  });

  it('switches the display mode and hides gas zones', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Pins' }));
    expect(canvasProps.current?.lootDisplayMode).toBe('pins');
    fireEvent.click(screen.getByRole('button', { name: 'Gas zones (1)' }));
    expect(canvasProps.current?.zones).toEqual([]);
  });

  it('refetches the loot data from the refresh button', async () => {
    const api = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(api.loot).toHaveBeenCalledTimes(2));
  });
});

describe('LootHeatmapView map-pack manager', () => {
  it('opens from the header button and closes with the modal close action', async () => {
    mockWorldApi({ packs: [alpha], loot: loot({ matchedMapId: 'alpha' }) });
    renderView(<LootHeatmapView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Map packs' }));
    await screen.findByRole('dialog', { name: 'Map Packs' });
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Map Packs' })).not.toBeInTheDocument(),
    );
  });
});

describe('LootHeatmapView deleting the shown pack', () => {
  it('drops it from the list without asking for its landmarks again', async () => {
    const api = mockWorldApi({
      packs: [alpha, beta],
      loot: loot({ worldName: null, matchedMapId: 'alpha' }),
    });
    const remove = vi.spyOn(worldApi, 'remove').mockResolvedValue(undefined);
    renderView(<LootHeatmapView />);
    await waitFor(() => expect(api.landmarks).toHaveBeenCalledWith('alpha'));
    fireEvent.click(screen.getByRole('button', { name: 'Map packs' }));
    api.landmarks.mockClear();
    // The list refetch never answers, so only the delete itself can drop the pack.
    api.list.mockReturnValue(new Promise(() => undefined));

    fireEvent.click(screen.getByRole('button', { name: 'Delete map pack Alpha Land' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Delete map pack?' })).getByRole('button', {
        name: 'Delete map pack',
      }),
    );

    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('beta'));
    await waitFor(() => expect(api.landmarks).toHaveBeenCalledWith('beta'));
    expect(remove).toHaveBeenCalledWith('alpha');
    expect(api.landmarks).not.toHaveBeenCalledWith('alpha');
    expect(screen.getByText('Installed Map Packs (1)')).toBeInTheDocument();
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('LootHeatmapView import', () => {
  it('shows the freshly imported pack', async () => {
    mockWorldApi({ packs: [alpha, beta], loot: loot({ matchedMapId: 'alpha' }) });
    vi.spyOn(worldApi, 'importPack').mockResolvedValue({
      map: beta,
      landmarksCount: 0,
      tilesCount: 1,
    });
    renderView(<LootHeatmapView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Map packs' }));
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
    fireEvent.change(input, {
      target: { files: [new File(['z'], 'beta.zip', { type: 'application/zip' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import Map Pack' }));
    await waitFor(() => expect(canvasProps.current?.pack.id).toBe('beta'));
  });
});

describe('LootHeatmapView without a server', () => {
  it('shows the empty-servers state', () => {
    mockServer(null);
    mockWorldApi();
    renderView(<LootHeatmapView />);
    expect(screen.getByRole('heading', { name: 'Loot Heatmap & Finder' })).toBeInTheDocument();
  });

  it('sends the user to server settings from the add-server button', () => {
    mockServer(null);
    mockWorldApi();
    renderView(<LootHeatmapView />);
    fireEvent.click(screen.getByRole('button', { name: /add/i }));
    expect(navigate).toHaveBeenCalledWith({ to: '/settings/server' });
  });

  it('shows a skeleton while the active server loads', () => {
    mockServer(null, { isLoading: true });
    mockWorldApi();
    const { container } = renderView(<LootHeatmapView />);
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });
});
