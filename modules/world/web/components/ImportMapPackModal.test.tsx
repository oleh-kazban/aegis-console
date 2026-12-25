// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { showToast } from '@aegis/ui';

import { pack } from '../__fixtures__/world';
import { worldApi, worldQueryKeys } from '../world.queries';

import { ImportMapPackModal } from './ImportMapPackModal';

import '@aegis/module-api/web/testing';

const alpha = pack({
  id: 'alpha',
  displayName: 'Alpha Land',
  source: { dayzMinorVersion: '1.28' },
});
const beta = pack({
  id: 'beta',
  displayName: 'Beta Isle',
  worldNames: ['beta'],
  generatedAt: '2026-01-02T03:04:05Z',
});

let success: MockInstance<typeof showToast.success>;
let error: MockInstance<typeof showToast.error>;

beforeEach(() => {
  success = vi.spyOn(showToast, 'success').mockReturnValue('t');
  error = vi.spyOn(showToast, 'error').mockReturnValue('t');
});

afterEach(() => vi.restoreAllMocks());

function setup(packs = [alpha, beta]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const keys = [worldQueryKeys.mapPacks(), worldQueryKeys.tactical('s'), ['servers']];
  for (const key of keys) client.setQueryData(key, { maps: [] });
  const invalidated = () => keys.map(key => client.getQueryState(key)?.isInvalidated);
  const onClose = vi.fn();
  const onImported = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ImportMapPackModal packs={packs} onClose={onClose} onImported={onImported} />
    </QueryClientProvider>,
  );
  return { invalidate, invalidated, onClose, onImported };
}

const pickFile = (name = 'pack.zip') => {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
  fireEvent.change(input, {
    target: { files: [new File(['zip'], name, { type: 'application/zip' })] },
  });
};
const importButton = () => screen.getByRole('button', { name: 'Import Map Pack' });

describe('ImportMapPackModal listing', () => {
  it('lists installed packs with version, metadata and date', () => {
    setup();
    expect(screen.getByText('Installed Map Packs (2)')).toBeInTheDocument();
    expect(screen.getByText('v1.28')).toBeInTheDocument();
    expect(screen.getByText(/alpha · 15.36 km · Satellite · z0–4/)).toBeInTheDocument();
    expect(screen.getByText(/beta .*· 2026-01-02/)).toBeInTheDocument();
  });

  it('shows an empty message without packs', () => {
    setup([]);
    expect(screen.getByText('No map packs installed yet.')).toBeInTheDocument();
  });
});

describe('ImportMapPackModal import', () => {
  it('shows an error and keeps import disabled for a file that is not a zip', () => {
    setup();
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('keeps the import button disabled until a file is chosen', () => {
    setup();
    expect(importButton()).toBeDisabled();
    pickFile();
    expect(importButton()).toBeEnabled();
  });

  it('uploads the file, toasts success, invalidates only the world data once, selects the pack and closes', async () => {
    const importPack = vi.spyOn(worldApi, 'importPack').mockResolvedValue({
      map: alpha,
      landmarksCount: 1,
      tilesCount: 12,
    });
    const { invalidate, invalidated, onImported, onClose } = setup();
    pickFile();
    fireEvent.click(importButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(importPack).toHaveBeenCalledWith(expect.objectContaining({ name: 'pack.zip' }));
    expect(success).toHaveBeenCalledWith(
      'Map Pack Imported',
      '"Alpha Land" imported (12 WebP tiles).',
      undefined,
    );
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidated()).toEqual([true, true, false]);
    expect(onImported).toHaveBeenCalledWith('alpha');
  });

  it('raises a red toast and stays open when the import fails', async () => {
    vi.spyOn(worldApi, 'importPack').mockRejectedValue(new Error('boom'));
    const { onClose, invalidate } = setup();
    pickFile();
    fireEvent.click(importButton());

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error.mock.calls[0][0]).toBe('Could not import map pack');
    expect(success).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ImportMapPackModal delete confirmation', () => {
  const askToDelete = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Delete map pack Alpha Land' }));
  const confirmDialog = () => screen.getByRole('alertdialog', { name: 'Delete map pack?' });

  it('names the pack in a confirmation and sends nothing before confirming', () => {
    const remove = vi.spyOn(worldApi, 'remove').mockResolvedValue(undefined);
    setup();
    askToDelete();
    expect(within(confirmDialog()).getByText(/"Alpha Land"/)).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });

  it('deletes nothing when cancelled', () => {
    const remove = vi.spyOn(worldApi, 'remove').mockResolvedValue(undefined);
    setup();
    askToDelete();
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog', { name: 'Delete map pack?' })).not.toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
  });

  it('deletes the confirmed pack, toasts success and refreshes the world queries once', async () => {
    const remove = vi.spyOn(worldApi, 'remove').mockResolvedValue(undefined);
    const { invalidate, invalidated } = setup();
    askToDelete();
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete map pack' }));

    await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
    expect(remove).toHaveBeenCalledWith('alpha');
    expect(success).toHaveBeenCalledWith(
      'Map Pack Removed',
      'The map pack has been deleted.',
      undefined,
    );
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidated()).toEqual([true, true, false]);
    await waitFor(() =>
      expect(
        screen.queryByRole('alertdialog', { name: 'Delete map pack?' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('raises a red toast and closes the confirmation when the delete fails', async () => {
    vi.spyOn(worldApi, 'remove').mockRejectedValue(new Error('nope'));
    setup();
    askToDelete();
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete map pack' }));

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error.mock.calls[0][0]).toBe('Could not delete map pack');
    expect(success).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole('alertdialog', { name: 'Delete map pack?' }),
      ).not.toBeInTheDocument(),
    );
  });
});
