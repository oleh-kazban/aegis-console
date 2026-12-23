import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { ServerModDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { UnsavedChangesScope } from '@aegis/web/core';

import { EditModModal } from './EditModModal';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: {
        ...actual.apiClient.mods,
        update: vi.fn(),
      },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const sampleMod: ServerModDto = {
  id: '22222222-2222-4222-8222-222222222222',
  serverId: SERVER_ID,
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: '1559212036',
  workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036',
  folderName: '@CF',
  name: 'CF',
  sizeBytes: 1024,
  remoteUpdatedAt: '2026-11-10T10:00:00.000Z',
  remoteCheckedAt: null,
  syncedWorkshopUpdatedAt: '2026-11-10T10:00:00.000Z',
  lastSyncedAt: '2026-11-10T10:00:00.000Z',
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: 0,
  createdAt: '2026-11-10T10:00:00.000Z',
  updatedAt: '2026-11-10T10:00:00.000Z',
};

// jsdom does not turn the Escape key into the native `cancel` event, so fire it on the dialog.
const pressEscape = (dialog: HTMLElement = screen.getByRole('dialog')) =>
  fireEvent(dialog, new Event('cancel', { cancelable: true }));

describe('EditModModal', () => {
  let queryClient: QueryClient;
  const mockOnClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('toast-ok');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-err');
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  });

  const renderModal = (props: Partial<React.ComponentProps<typeof EditModModal>> = {}) =>
    render(
      <QueryClientProvider client={queryClient}>
        <EditModModal
          isOpen
          mod={sampleMod}
          serverId={SERVER_ID}
          isServerLocked={false}
          onClose={mockOnClose}
          {...props}
        />
      </QueryClientProvider>,
    );

  it('renders nothing when closed or mod is null', () => {
    const { container: closed } = renderModal({ isOpen: false });
    expect(closed).toBeEmptyDOMElement();

    const { container: noMod } = renderModal({ mod: null });
    expect(noMod).toBeEmptyDOMElement();
  });

  it('validates mod name and @folderName format client-side before calling API', () => {
    renderModal();

    const nameInput = screen.getByLabelText('Mod Name');
    const folderInput = screen.getByLabelText('@Folder Name');

    fireEvent.change(nameInput, { target: { value: '   ' } });
    fireEvent.change(folderInput, { target: { value: 'CF' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(screen.getByText('Mod name is required.')).toBeInTheDocument();
    expect(
      screen.getByText('Mod folder name must start with @ and include at least one character.'),
    ).toBeInTheDocument();

    fireEvent.change(folderInput, { target: { value: '@CF;bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(screen.getByText('Mod folder name contains forbidden characters.')).toBeInTheDocument();

    expect(apiClient.mods.update).not.toHaveBeenCalled();
  });

  it('requires a folder name and sends no update when it is cleared', () => {
    renderModal();

    fireEvent.change(screen.getByLabelText('@Folder Name'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(screen.getByText('Mod folder name is required.')).toBeInTheDocument();
    expect(apiClient.mods.update).not.toHaveBeenCalled();
  });

  it('submits updated mod configuration,switches loadTarget, and closes on success', async () => {
    vi.mocked(apiClient.mods.update).mockResolvedValueOnce({
      ...sampleMod,
      name: 'CF Renamed',
      folderName: '@CF_New',
      loadTarget: 'server_only',
    });

    renderModal();

    fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: '  CF Renamed  ' } });
    fireEvent.change(screen.getByLabelText('@Folder Name'), { target: { value: '  @CF_New  ' } });
    fireEvent.click(screen.getByLabelText('Load Target'));
    fireEvent.click(await screen.findByRole('option', { name: /Server Only/i }));

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(apiClient.mods.update).toHaveBeenCalledWith(SERVER_ID, sampleMod.id, {
        name: 'CF Renamed',
        folderName: '@CF_New',
        loadTarget: 'server_only',
      });
      expect(mockOnClose).toHaveBeenCalled();
    });

    expect(showToast.success).toHaveBeenCalled();
  });

  it('maps server ApiError fieldErrors onto folderName input without an error toast, and respects isServerLocked', async () => {
    vi.mocked(apiClient.mods.update).mockRejectedValueOnce(
      new ApiError('Conflict', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'MOD_ALREADY_INSTALLED',
        message: 'Folder already exists',
        fieldErrors: {
          folderName: {
            code: 'INVALID_VALUE',
            message: 'Folder "@Other" is already in use.',
          },
        },
      }),
    );

    renderModal();

    fireEvent.change(screen.getByLabelText('@Folder Name'), { target: { value: '@Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByText('Folder "@Other" is already in use.')).toBeInTheDocument();
    });
    expect(showToast.error).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();

    const { unmount } = renderModal({ isServerLocked: true });
    const saveButtons = screen.getAllByRole('button', { name: 'Save Changes' });
    expect(saveButtons[saveButtons.length - 1]).toHaveAttribute('aria-disabled', 'true');
    unmount();
  });

  it('raises the red toast when the update fails with a 500 and no field errors', async () => {
    vi.mocked(apiClient.mods.update).mockRejectedValueOnce(
      new ApiError('Boom', 500, {
        statusCode: 500,
        error: 'Internal Server Error',
        errorCode: 'INTERNAL_ERROR',
        message: 'Boom',
      }),
    );

    renderModal();

    fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it('keeps Save Changes inert until the mod changes and again after reverting (DSM-00137)', () => {
    renderModal();
    const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
    const nameInput = screen.getByLabelText('Mod Name');

    expect(saveBtn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(saveBtn.closest('form')!);
    expect(apiClient.mods.update).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: 'Renamed' } });
    expect(saveBtn).not.toHaveAttribute('aria-disabled');

    fireEvent.change(nameInput, { target: { value: ` ${sampleMod.name} ` } });
    expect(saveBtn).toHaveAttribute('aria-disabled', 'true');
  });

  it('closes on Escape key or backdrop click and ignores rapid duplicate submit clicks while in flight (QA-01, QA-02)', async () => {
    let resolveUpdate!: (val: ServerModDto) => void;
    vi.mocked(apiClient.mods.update).mockReturnValueOnce(
      new Promise(resolve => {
        resolveUpdate = resolve;
      }),
    );

    renderModal();

    pressEscape();
    expect(mockOnClose).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(mockOnClose).toHaveBeenCalledTimes(2);

    fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Renamed' } });
    const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
    const form = saveBtn.closest('form')!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(apiClient.mods.update).toHaveBeenCalledTimes(1);
    });

    resolveUpdate(sampleMod);
    await waitFor(() => {
      expect(mockOnClose).toHaveBeenCalledTimes(3);
    });
  });

  describe('unsaved changes guard (DSM-00138)', () => {
    const renderGuarded = () =>
      render(
        <QueryClientProvider client={queryClient}>
          <UnsavedChangesScope>
            <EditModModal
              isOpen
              mod={sampleMod}
              serverId={SERVER_ID}
              isServerLocked={false}
              onClose={mockOnClose}
            />
          </UnsavedChangesScope>
        </QueryClientProvider>,
      );
    const discardDialog = () =>
      screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' });

    it('closes without asking while unchanged', () => {
      renderGuarded();

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      pressEscape();

      expect(mockOnClose).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('asks before Cancel, X, Escape and backdrop discard edits; "Keep editing" keeps them', async () => {
      renderGuarded();
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'CF Renamed' } });

      const closeAttempts = [
        () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })),
        () => fireEvent.click(screen.getByRole('button', { name: 'Close dialog' })),
        () => pressEscape(),
        () => fireEvent.click(screen.getByRole('dialog')),
      ];
      for (const attempt of closeAttempts) {
        attempt();
        fireEvent.click(within(discardDialog()).getByRole('button', { name: 'Keep editing' }));
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      }

      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Mod Name')).toHaveValue('CF Renamed');
    });

    it('Escape inside the confirmation keeps editing without closing the modal, then Discard closes it', async () => {
      renderGuarded();
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'CF Renamed' } });

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
      pressEscape(discardDialog());

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Mod Name')).toHaveValue('CF Renamed');

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
      fireEvent.click(within(discardDialog()).getByRole('button', { name: 'Discard changes' }));
      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
    });

    it('closes without asking after a successful save', async () => {
      vi.mocked(apiClient.mods.update).mockResolvedValueOnce({ ...sampleMod, name: 'CF Renamed' });
      renderGuarded();
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'CF Renamed' } });

      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });
});
