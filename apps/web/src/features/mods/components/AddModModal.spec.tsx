import { type ReactNode, useState } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { ServerModDto, WorkshopResolvedItemDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { UnsavedChangesScope } from '@aegis/web/core';

import { AddModModal } from './AddModModal';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    onClick,
    ...props
  }: {
    children: ReactNode;
    to: string;
    onClick?: () => void;
  }) => (
    <a href={to} onClick={onClick} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      mods: {
        ...actual.apiClient.mods,
        lookupWorkshop: vi.fn(),
        searchWorkshop: vi.fn(),
        add: vi.fn(),
        batchAdd: vi.fn(),
      },
    },
  };
});

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW_ISO = '2026-11-10T10:00:00.000Z';

const itemCF: WorkshopResolvedItemDto = {
  workshopId: '1559212036',
  name: 'CF',
  suggestedFolderName: '@CF',
  shortDescription: 'Community Framework',
  previewUrl: null,
  sizeBytes: 5 * 1024 * 1024,
  remoteUpdatedAt: NOW_ISO,
};

const itemCOT: WorkshopResolvedItemDto = {
  workshopId: '1564026768',
  name: 'Community Online Tools',
  suggestedFolderName: '@Community-Online-Tools',
  shortDescription: 'Admin tools',
  previewUrl: null,
  sizeBytes: 12 * 1024 * 1024,
  remoteUpdatedAt: NOW_ISO,
};

const itemVPP: WorkshopResolvedItemDto = {
  workshopId: '1828439124',
  name: 'VPPAdminTools',
  suggestedFolderName: '@VPPAdminTools',
  shortDescription: 'Admin tools',
  previewUrl: null,
  sizeBytes: 8 * 1024 * 1024,
  remoteUpdatedAt: NOW_ISO,
};

const createdMod: ServerModDto = {
  id: '22222222-2222-4222-8222-222222222222',
  serverId: SERVER_ID,
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: itemCF.workshopId,
  workshopUrl: `https://steamcommunity.com/sharedfiles/filedetails/?id=${itemCF.workshopId}`,
  folderName: '@CF',
  name: 'CF',
  sizeBytes: itemCF.sizeBytes,
  remoteUpdatedAt: NOW_ISO,
  remoteCheckedAt: null,
  syncedWorkshopUpdatedAt: NOW_ISO,
  lastSyncedAt: NOW_ISO,
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: 0,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

// jsdom does not turn the Escape key into the native `cancel` event, so fire it on the dialog.
const pressEscape = (dialog: HTMLElement = screen.getByRole('dialog')) =>
  fireEvent(dialog, new Event('cancel', { cancelable: true }));

describe('AddModModal', () => {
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

  const renderModal = (installedWorkshopIds = new Set<string>(), isOpen = true) =>
    render(
      <QueryClientProvider client={queryClient}>
        <AddModModal
          isOpen={isOpen}
          serverId={SERVER_ID}
          installedWorkshopIds={installedWorkshopIds}
          onClose={mockOnClose}
        />
      </QueryClientProvider>,
    );

  it('renders nothing when isOpen is false', () => {
    const { container } = renderModal(new Set(), false);
    expect(container).toBeEmptyDOMElement();
  });

  describe('focus (TD-WEB-006, R-MOD-4)', () => {
    it('moves focus into the dialog, onto the first field, when it opens', () => {
      renderModal();

      const dialog = screen.getByRole('dialog');
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
      expect(screen.getByLabelText('Steam Workshop URL or PublishedFileId')).toHaveFocus();
    });

    it('returns focus to the button that opened it when it closes', () => {
      function Opener() {
        const [open, setOpen] = useState(false);
        return (
          <QueryClientProvider client={queryClient}>
            <button type="button" onClick={() => setOpen(true)}>
              Add Mod
            </button>
            <AddModModal
              isOpen={open}
              serverId={SERVER_ID}
              installedWorkshopIds={new Set()}
              onClose={() => setOpen(false)}
            />
          </QueryClientProvider>
        );
      }
      render(<Opener />);
      const opener = screen.getByRole('button', { name: 'Add Mod' });
      opener.focus();
      fireEvent.click(opener);
      expect(screen.getByLabelText('Steam Workshop URL or PublishedFileId')).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    });
  });

  it.each([
    ['URL / ID / Collection', /URL \/ ID/i],
    ['Search Workshop', /Search Workshop/i],
  ])('closes from the Cancel button of the %s tab', (_name, tab) => {
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: tab }));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('changes the Load Target after a Workshop lookup', async () => {
    vi.mocked(apiClient.mods.lookupWorkshop).mockResolvedValueOnce({
      kind: 'item',
      collectionTitle: null,
      items: [itemCF],
      skippedCount: 0,
    });
    renderModal();
    fireEvent.change(screen.getByLabelText('Steam Workshop URL or PublishedFileId'), {
      target: { value: '1559212036' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lookup' }));
    await screen.findByLabelText('Select CF');

    // The kept-mounted Local Mod tab has a Load Target too; the active tab comes first.
    fireEvent.click(screen.getAllByLabelText('Load Target')[0]);
    fireEvent.click(await screen.findByRole('option', { name: /Server Only/i }));

    expect(await screen.findByRole('heading', { name: 'Add Server-Only Mod' })).toBeInTheDocument();
  });

  it('changes the Load Target after a Workshop search', async () => {
    vi.mocked(apiClient.mods.searchWorkshop).mockResolvedValueOnce({
      items: [itemCF],
      total: 1,
      page: 1,
      pageSize: 10,
    });
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: /Search Workshop/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByLabelText('Select CF');

    fireEvent.click(screen.getAllByLabelText('Load Target')[0]);
    fireEvent.click(await screen.findByRole('option', { name: /Server Only/i }));

    expect(screen.getByRole('heading', { name: 'Add Server-Only Mod' })).toBeInTheDocument();
  });

  it('derives modal heading dynamically from active tab and selected Load Target', async () => {
    renderModal();

    // Tab 1 (URL / ID / Collection) defaults to client_server
    expect(screen.getByRole('heading', { name: 'Add Client & Server Mod' })).toBeInTheDocument();

    // Tab 3 (Local Mod) defaults to server_only
    fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
    expect(screen.getByRole('heading', { name: 'Add Server-Only Mod' })).toBeInTheDocument();

    // Changing Load Target in Tab 3 updates heading dynamically
    fireEvent.click(screen.getByLabelText('Load Target'));
    fireEvent.click(await screen.findByRole('option', { name: /Client & Server/i }));
    expect(screen.getByRole('heading', { name: 'Add Client & Server Mod' })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Load Target'));
    fireEvent.click(await screen.findByRole('option', { name: /Server Only/i }));
    expect(screen.getByRole('heading', { name: 'Add Server-Only Mod' })).toBeInTheDocument();

    // Switching back to Tab 2 (Search Workshop) reflects its client_server default
    fireEvent.click(screen.getByRole('tab', { name: /Search Workshop/i }));
    expect(screen.getByRole('heading', { name: 'Add Client & Server Mod' })).toBeInTheDocument();

    // Switching back to Tab 3 preserves Tab 3's selected server_only target
    fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
    expect(screen.getByRole('heading', { name: 'Add Server-Only Mod' })).toBeInTheDocument();
  });

  describe('Tab 1: URL / ID / Collection', () => {
    it('validates empty input and surfaces STEAM_WORKSHOP_INVALID_INPUT inline without a toast', async () => {
      renderModal();

      fireEvent.click(screen.getByRole('button', { name: 'Lookup' }));
      expect(
        screen.getByText('Enter a Steam Workshop URL or PublishedFileId.'),
      ).toBeInTheDocument();
      expect(apiClient.mods.lookupWorkshop).not.toHaveBeenCalled();

      vi.mocked(apiClient.mods.lookupWorkshop).mockRejectedValueOnce(
        new ApiError('Invalid input', 400, {
          statusCode: 400,
          error: 'Bad Request',
          errorCode: 'STEAM_WORKSHOP_INVALID_INPUT',
          message: 'Bad URL',
        }),
      );

      fireEvent.change(screen.getByLabelText('Steam Workshop URL or PublishedFileId'), {
        target: { value: 'https://evil.com/?id=123' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lookup' }));

      await waitFor(() => {
        expect(
          screen.getByText('Enter a numeric Workshop ID or a steamcommunity.com Workshop URL.'),
        ).toBeInTheDocument();
      });
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('resolves a single Workshop item and submits via apiClient.mods.add with markAsInstalled', async () => {
      vi.mocked(apiClient.mods.lookupWorkshop).mockResolvedValueOnce({
        kind: 'item',
        collectionTitle: null,
        items: [itemCF],
        skippedCount: 0,
      });
      vi.mocked(apiClient.mods.add).mockResolvedValueOnce(createdMod);

      renderModal();

      fireEvent.change(screen.getByLabelText('Steam Workshop URL or PublishedFileId'), {
        target: { value: '1559212036' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lookup' }));

      await waitFor(() => {
        expect(screen.getByText('CF')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByLabelText(/Mark as already installed/i));
      fireEvent.click(screen.getByRole('button', { name: 'Add Selected Mod' }));

      await waitFor(() => {
        expect(apiClient.mods.add).toHaveBeenCalledWith(SERVER_ID, {
          sourceType: 'workshop',
          workshopId: '1559212036',
          name: 'CF',
          folderName: '@CF',
          loadTarget: 'client_server',
          enabled: true,
          sizeBytes: itemCF.sizeBytes,
          remoteUpdatedAt: NOW_ISO,
          markAsInstalled: true,
        });
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('resolves a collection with non-DayZ skipped notice, disables already-installed items, and batch-adds new selections', async () => {
      vi.mocked(apiClient.mods.lookupWorkshop).mockResolvedValueOnce({
        kind: 'collection',
        collectionTitle: 'Essential Pack',
        items: [itemCF, itemCOT, itemVPP],
        skippedCount: 2,
      });
      vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
        added: [createdMod],
        skippedCount: 0,
        mods: [createdMod],
        launchPreview: {
          modFlag: '-mod=@CF',
          serverModFlag: '',
          combinedArgs: ['-mod=@CF'],
          missingFolderCount: 0,
        },
        updateAvailableCount: 0,
      });

      renderModal(new Set([itemCF.workshopId]));

      fireEvent.change(screen.getByLabelText('Steam Workshop URL or PublishedFileId'), {
        target: { value: 'https://steamcommunity.com/sharedfiles/filedetails/?id=999999999' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lookup' }));

      await waitFor(() => {
        expect(screen.getByText('Essential Pack')).toBeInTheDocument();
      });

      expect(screen.getByText('Non-DayZ Items Filtered')).toBeInTheDocument();
      expect(screen.getByText('Already added')).toBeInTheDocument();
      expect(screen.getByLabelText('Select CF')).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Add 2 Mods' }));

      await waitFor(() => {
        expect(apiClient.mods.batchAdd).toHaveBeenCalledWith(SERVER_ID, {
          mods: [
            expect.objectContaining({ workshopId: itemCOT.workshopId }),
            expect.objectContaining({ workshopId: itemVPP.workshopId }),
          ],
        });
        expect(mockOnClose).toHaveBeenCalled();
      });
    });
  });

  describe('Tab 2: Search Workshop', () => {
    it('renders STEAM_WEB_API_KEY_REQUIRED notice with link to /settings/steam when API key is not configured', async () => {
      vi.mocked(apiClient.mods.searchWorkshop).mockRejectedValueOnce(
        new ApiError('API key missing', 400, {
          statusCode: 400,
          error: 'Bad Request',
          errorCode: 'STEAM_WEB_API_KEY_REQUIRED',
          message: 'API key required',
        }),
      );

      renderModal();

      fireEvent.click(screen.getByRole('tab', { name: /Search Workshop/i }));
      fireEvent.change(screen.getByLabelText('Search DayZ Steam Workshop'), {
        target: { value: 'Trader' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));

      await waitFor(() => {
        expect(screen.getByText('Steam Web API Key Required')).toBeInTheDocument();
      });
      expect(showToast.error).not.toHaveBeenCalled();

      const settingsLink = screen.getByRole('link', {
        name: /Configure Steam Web API Key in Steam Settings/i,
      });
      expect(settingsLink).toHaveAttribute('href', '/settings/steam');
      fireEvent.click(settingsLink);
      expect(mockOnClose).toHaveBeenCalled();
    });

    it('paginates search results and batch-adds selected Workshop mods', async () => {
      vi.mocked(apiClient.mods.searchWorkshop)
        .mockResolvedValueOnce({
          items: [itemCF],
          total: 15,
          page: 1,
          pageSize: 10,
        })
        .mockResolvedValueOnce({
          items: [itemCOT],
          total: 15,
          page: 2,
          pageSize: 10,
        });
      vi.mocked(apiClient.mods.batchAdd).mockResolvedValueOnce({
        added: [createdMod],
        skippedCount: 0,
        mods: [createdMod],
        launchPreview: {
          modFlag: '-mod=@Community-Online-Tools',
          serverModFlag: '',
          combinedArgs: ['-mod=@Community-Online-Tools'],
          missingFolderCount: 0,
        },
        updateAvailableCount: 0,
      });

      renderModal();
      fireEvent.click(screen.getByRole('tab', { name: /Search Workshop/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));

      await waitFor(() => {
        expect(screen.getByText('Showing 1 to 10 of 15 items')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
      await waitFor(() => {
        expect(apiClient.mods.searchWorkshop).toHaveBeenLastCalledWith({
          q: '',
          page: 2,
          pageSize: 10,
        });
        expect(screen.getByText('Community Online Tools')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByLabelText('Select Community Online Tools'));
      fireEvent.click(screen.getByRole('button', { name: 'Add 1 Mod' }));

      await waitFor(() => {
        expect(apiClient.mods.batchAdd).toHaveBeenCalledWith(SERVER_ID, {
          mods: [expect.objectContaining({ workshopId: itemCOT.workshopId })],
        });
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('clamps Pagination totalPages to WORKSHOP_SEARCH_MAX_PAGE (1000) when total exceeds 10000 items', async () => {
      vi.mocked(apiClient.mods.searchWorkshop).mockResolvedValueOnce({
        items: [itemCF],
        total: 25000,
        page: 1,
        pageSize: 10,
      });

      renderModal();
      fireEvent.click(screen.getByRole('tab', { name: /Search Workshop/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Page 1000' })).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: 'Page 2500' })).not.toBeInTheDocument();
    });
  });

  describe('Tab 3: Local Mod', () => {
    it('calls onClose when Cancel is clicked on an untouched form', () => {
      renderModal();

      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('validates local mod fields client-side and submits local mod DTO', async () => {
      vi.mocked(apiClient.mods.add).mockResolvedValueOnce({
        ...createdMod,
        sourceType: 'local',
        workshopId: null,
        workshopUrl: null,
        folderName: '@ServerScripts',
        name: 'Server Scripts',
        loadTarget: 'server_only',
        syncStatus: 'local',
      });

      renderModal();

      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Add Local Mod' }));

      expect(screen.getByText('Mod name is required.')).toBeInTheDocument();
      expect(screen.getByText('Mod folder name is required.')).toBeInTheDocument();
      expect(screen.getByLabelText('Mod Name')).toHaveFocus();
      expect(apiClient.mods.add).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText('Mod Name'), {
        target: { value: 'Server Scripts' },
      });
      fireEvent.change(screen.getByLabelText('@Folder Name'), {
        target: { value: '@ServerScripts' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add Local Mod' }));

      await waitFor(() => {
        expect(apiClient.mods.add).toHaveBeenCalledWith(SERVER_ID, {
          sourceType: 'local',
          name: 'Server Scripts',
          folderName: '@ServerScripts',
          loadTarget: 'server_only',
          enabled: true,
        });
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('highlights the conflicting folder inline and raises no error toast when the API rejects the local mod', async () => {
      vi.mocked(apiClient.mods.add).mockRejectedValueOnce(
        new ApiError('Conflict', 409, {
          statusCode: 409,
          error: 'Conflict',
          errorCode: 'MOD_ALREADY_INSTALLED',
          message: 'Folder already exists',
          params: { identifier: '@ServerScripts' },
          fieldErrors: {
            folderName: { code: 'INVALID_VALUE', message: 'Folder "@ServerScripts" is in use.' },
          },
        }),
      );

      renderModal();

      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Server Scripts' } });
      fireEvent.change(screen.getByLabelText('@Folder Name'), {
        target: { value: '@ServerScripts' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add Local Mod' }));

      await waitFor(() => {
        expect(screen.getByText('Folder "@ServerScripts" is in use.')).toBeInTheDocument();
      });
      expect(showToast.error).not.toHaveBeenCalled();
      expect(mockOnClose).not.toHaveBeenCalled();
    });

    it('raises the red toast when the local mod fails with a 500 and no field errors', async () => {
      vi.mocked(apiClient.mods.add).mockRejectedValueOnce(
        new ApiError('Boom', 500, {
          statusCode: 500,
          error: 'Internal Server Error',
          errorCode: 'INTERNAL_ERROR',
          message: 'Boom',
        }),
      );

      renderModal();

      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Server Scripts' } });
      fireEvent.change(screen.getByLabelText('@Folder Name'), {
        target: { value: '@ServerScripts' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add Local Mod' }));

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(mockOnClose).not.toHaveBeenCalled();
    });

    it('guards against rapid duplicate submit clicks across UrlLookupTab, WorkshopSearchTab, and LocalModTab (QA-01)', async () => {
      let resolveLookup!: (val: Awaited<ReturnType<typeof apiClient.mods.lookupWorkshop>>) => void;
      vi.mocked(apiClient.mods.lookupWorkshop).mockReturnValueOnce(
        new Promise(resolve => {
          resolveLookup = resolve;
        }),
      );

      let resolveSingleAdd!: (val: ServerModDto) => void;
      vi.mocked(apiClient.mods.add).mockReturnValueOnce(
        new Promise(resolve => {
          resolveSingleAdd = resolve;
        }),
      );

      renderModal();

      // 1. UrlLookupTab lookup guard
      const urlInput = screen.getByLabelText('Steam Workshop URL or PublishedFileId');
      fireEvent.change(urlInput, { target: { value: '1559212036' } });
      const lookupBtn = screen.getByRole('button', { name: 'Lookup' });
      const lookupForm = lookupBtn.closest('form')!;
      fireEvent.submit(lookupForm);
      fireEvent.submit(lookupForm);
      await waitFor(() => {
        expect(apiClient.mods.lookupWorkshop).toHaveBeenCalledTimes(1);
      });

      resolveLookup({
        kind: 'item',
        collectionTitle: null,
        items: [itemCF],
        skippedCount: 0,
      });

      await waitFor(() => {
        expect(screen.getByText('CF')).toBeInTheDocument();
      });

      // 2. UrlLookupTab addSelected guard
      const addModBtn = screen.getByRole('button', { name: 'Add Selected Mod' });
      fireEvent.click(addModBtn);
      fireEvent.click(addModBtn);
      await waitFor(() => {
        expect(apiClient.mods.add).toHaveBeenCalledTimes(1);
      });

      // 3. Switch to Search Workshop tab and test search & batchAdd guards
      fireEvent.click(screen.getByRole('tab', { name: /Search Workshop/i }));
      let resolveSearch!: (val: Awaited<ReturnType<typeof apiClient.mods.searchWorkshop>>) => void;
      vi.mocked(apiClient.mods.searchWorkshop).mockReturnValueOnce(
        new Promise(resolve => {
          resolveSearch = resolve;
        }),
      );

      const searchBtn = screen.getByRole('button', { name: 'Search' });
      const searchForm = searchBtn.closest('form')!;
      fireEvent.submit(searchForm);
      fireEvent.submit(searchForm);
      await waitFor(() => {
        expect(apiClient.mods.searchWorkshop).toHaveBeenCalledTimes(1);
      });

      resolveSearch({
        items: [itemCOT],
        total: 1,
        page: 1,
        pageSize: 10,
      });

      await waitFor(() => {
        expect(screen.getByText('Community Online Tools')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByLabelText('Select Community Online Tools'));

      let resolveBatchAdd!: (val: Awaited<ReturnType<typeof apiClient.mods.batchAdd>>) => void;
      vi.mocked(apiClient.mods.batchAdd).mockReturnValueOnce(
        new Promise(resolve => {
          resolveBatchAdd = resolve;
        }),
      );

      const batchAddBtn = screen.getByRole('button', { name: 'Add 1 Mod' });
      fireEvent.click(batchAddBtn);
      fireEvent.click(batchAddBtn);
      await waitFor(() => {
        expect(apiClient.mods.batchAdd).toHaveBeenCalledTimes(1);
      });

      // 4. Switch to Local Mod tab and test local mod submit guard
      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      let resolveLocalAdd!: (val: ServerModDto) => void;
      vi.mocked(apiClient.mods.add).mockReturnValueOnce(
        new Promise(resolve => {
          resolveLocalAdd = resolve;
        }),
      );

      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Local1' } });
      fireEvent.change(screen.getByLabelText('@Folder Name'), { target: { value: '@Local1' } });
      const localSubmitBtn = screen.getByRole('button', { name: 'Add Local Mod' });
      const localForm = localSubmitBtn.closest('form')!;
      fireEvent.submit(localForm);
      fireEvent.submit(localForm);
      // 1 from UrlLookupTab + 1 from LocalModTab = 2
      await waitFor(() => {
        expect(apiClient.mods.add).toHaveBeenCalledTimes(2);
      });

      resolveSingleAdd(createdMod);
      resolveBatchAdd({
        added: [createdMod],
        skippedCount: 0,
        mods: [createdMod],
        launchPreview: {
          modFlag: '-mod=@CF',
          serverModFlag: '',
          combinedArgs: ['-mod=@CF'],
          missingFolderCount: 0,
        },
        updateAvailableCount: 0,
      });
      resolveLocalAdd(createdMod);

      await waitFor(() => {
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('closes on Escape or backdrop click and resets dirty state when closed and re-opened (QA-02, QA-05)', () => {
      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <AddModModal
            isOpen={true}
            serverId={SERVER_ID}
            installedWorkshopIds={new Set()}
            onClose={mockOnClose}
          />
        </QueryClientProvider>,
      );

      pressEscape();
      expect(mockOnClose).toHaveBeenCalledTimes(1);

      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog);
      expect(mockOnClose).toHaveBeenCalledTimes(2);

      // Switch tab and dirty input, then close and re-open
      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Dirty Mod' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add Local Mod' }));
      expect(screen.getByText('Mod folder name is required.')).toBeInTheDocument();

      rerender(
        <QueryClientProvider client={queryClient}>
          <AddModModal
            isOpen={false}
            serverId={SERVER_ID}
            installedWorkshopIds={new Set()}
            onClose={mockOnClose}
          />
        </QueryClientProvider>,
      );

      rerender(
        <QueryClientProvider client={queryClient}>
          <AddModModal
            isOpen={true}
            serverId={SERVER_ID}
            installedWorkshopIds={new Set()}
            onClose={mockOnClose}
          />
        </QueryClientProvider>,
      );

      // Resets to default tab 'url' and fresh state
      expect(screen.getByRole('heading', { name: 'Add Client & Server Mod' })).toBeInTheDocument();
      expect(screen.getByLabelText('Steam Workshop URL or PublishedFileId')).toHaveValue('');
      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      expect(screen.getByLabelText('Mod Name')).toHaveValue('');
      expect(screen.queryByText('Mod folder name is required.')).not.toBeInTheDocument();
    });
  });

  describe('unsaved changes guard (DSM-00138)', () => {
    const renderGuarded = () =>
      render(
        <QueryClientProvider client={queryClient}>
          <UnsavedChangesScope>
            <AddModModal
              isOpen
              serverId={SERVER_ID}
              installedWorkshopIds={new Set()}
              onClose={mockOnClose}
            />
          </UnsavedChangesScope>
        </QueryClientProvider>,
      );
    const discardDialog = () =>
      screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' });

    it('closes without asking when the Local Mod form is empty', () => {
      renderGuarded();

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(mockOnClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('keeps local mod input across tab switches and asks before any close discards it', async () => {
      renderGuarded();
      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      fireEvent.change(screen.getByLabelText('Mod Name'), { target: { value: 'Server Scripts' } });

      fireEvent.click(screen.getByRole('tab', { name: /URL \/ ID/i }));
      fireEvent.click(screen.getByRole('tab', { name: /Local Mod/i }));
      expect(screen.getByLabelText('Mod Name')).toHaveValue('Server Scripts');

      // Cancel on another tab still protects the local input
      fireEvent.click(screen.getByRole('tab', { name: /URL \/ ID/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(within(discardDialog()).getByRole('button', { name: 'Keep editing' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(mockOnClose).not.toHaveBeenCalled();

      pressEscape();
      fireEvent.click(within(discardDialog()).getByRole('button', { name: 'Discard changes' }));
      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
    });
  });
});
