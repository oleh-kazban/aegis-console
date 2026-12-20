import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@aegis/web/core';
import { authStorage } from '@aegis/web/features/auth/auth.storage';

import { mockAdminAuth, renderRoute } from './__fixtures__/router-harness';

vi.mock('./features/world', () => ({
  TacticalMapView: () => <h1>Tactical view stub</h1>,
  LootHeatmapView: () => <h1>Loot view stub</h1>,
}));

describe('world routes', () => {
  beforeEach(() => {
    authStorage.clear();
    queryClient.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  it('renders the tactical map view at /world/map', async () => {
    renderRoute('/world/map', mockAdminAuth);
    expect(await screen.findByRole('heading', { name: 'Tactical view stub' })).toBeInTheDocument();
  });

  it('renders the loot heatmap view at /world/loot', async () => {
    renderRoute('/world/loot', mockAdminAuth);
    expect(await screen.findByRole('heading', { name: 'Loot view stub' })).toBeInTheDocument();
  });
});
