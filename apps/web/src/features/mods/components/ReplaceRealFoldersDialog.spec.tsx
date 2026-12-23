import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ServerModDto } from '@aegis/api-contracts';

import { ReplaceRealFoldersDialog } from './ReplaceRealFoldersDialog';

const NOW_ISO = '2026-12-23T10:00:00.000Z';

const mod = (n: number, overrides: Partial<ServerModDto> = {}): ServerModDto => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  serverId: '11111111-1111-4111-a111-111111111111',
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: String(1000 + n),
  workshopUrl: null,
  folderName: `@Mod${n}`,
  name: `Mod ${n}`,
  sizeBytes: 1,
  remoteUpdatedAt: NOW_ISO,
  remoteCheckedAt: null,
  syncedWorkshopUpdatedAt: NOW_ISO,
  lastSyncedAt: NOW_ISO,
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: n,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
  ...overrides,
});

function renderDialog(mods: ServerModDto[], isLoading = false) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ReplaceRealFoldersDialog
      mods={mods}
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { onConfirm, onCancel };
}

describe('ReplaceRealFoldersDialog', () => {
  it('lists every affected folder with the mod name and the backup name pattern', () => {
    renderDialog([mod(1), mod(2)]);

    expect(screen.getByRole('alertdialog', { hidden: true })).toBeInTheDocument();
    expect(screen.getByText('Back up and replace real folders')).toBeInTheDocument();
    expect(screen.getByText('@Mod1')).toBeInTheDocument();
    expect(screen.getByText('@Mod2')).toBeInTheDocument();
    expect(screen.getByText('Mod 1')).toBeInTheDocument();
    expect(screen.getByText(/@folder\.bak-YYYYMMDD-HHMMSS/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is deleted/)).toBeInTheDocument();
  });

  it('sends nothing until the confirm button is pressed', () => {
    const { onConfirm, onCancel } = renderDialog([mod(1)]);

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Back up and replace' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('closes without confirming when Cancel is pressed', () => {
    const { onConfirm, onCancel } = renderDialog([mod(1)]);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('falls back to the mod name when a mod has no folder name', () => {
    renderDialog([mod(1, { folderName: undefined, name: 'Only Name' })]);

    expect(screen.getAllByText('Only Name').length).toBeGreaterThan(0);
  });

  it('caps the list at 100 and says how many more there are', () => {
    renderDialog(Array.from({ length: 103 }, (_, i) => mod(i + 1)));

    expect(screen.getByText('@Mod100')).toBeInTheDocument();
    expect(screen.queryByText('@Mod101')).not.toBeInTheDocument();
    expect(screen.getByText(/and 3 more/)).toBeInTheDocument();
  });

  it('shows the batch limit note only when more folders remain', () => {
    const { unmount } = render(
      <ReplaceRealFoldersDialog
        mods={[mod(1), mod(2)]}
        remaining={5}
        isLoading={false}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/This run handles the first 2 folders\. 5 more stay listed/),
    ).toBeInTheDocument();
    unmount();

    renderDialog([mod(1)]);
    expect(screen.queryByText(/This run handles the first/)).not.toBeInTheDocument();
  });

  it('shows the busy state on the confirm button and ignores clicks while the request runs', () => {
    const { onConfirm } = renderDialog([mod(1)], true);

    const confirm = screen.getByRole('button', { name: /Back up and replace/ });
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();

    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('exposes the folder list as a labelled, keyboard-focusable list', () => {
    renderDialog([mod(1)]);

    const list = screen.getByRole('list', { name: 'Real folders to replace' });
    expect(list).toHaveAttribute('tabindex', '0');
  });
});
