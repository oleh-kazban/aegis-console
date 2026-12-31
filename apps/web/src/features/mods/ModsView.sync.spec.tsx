import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type {
  BackgroundTaskDto,
  ServerModDto,
  ServerModsListResponseDto,
  ServerSummaryDto,
  SteamCmdHealthDto,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { ModsView } from './ModsView';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const NOW_ISO = '2026-11-10T10:00:00.000Z';

const server: ServerSummaryDto = {
  id: SERVER_ID,
  name: 'DayZ Chernarus',
  description: null,
  status: 'stopped',
  gamePort: 2302,
  queryPort: 27016,
  rconPort: 2310,
  isDefault: true,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const modCF: ServerModDto = {
  id: '22222222-2222-4222-8222-222222222221',
  serverId: SERVER_ID,
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: '1559212036',
  workshopUrl: null,
  folderName: '@CF',
  name: 'CF',
  sizeBytes: 1024,
  remoteUpdatedAt: NOW_ISO,
  remoteCheckedAt: null,
  syncedWorkshopUpdatedAt: NOW_ISO,
  lastSyncedAt: NOW_ISO,
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: 0,
  canDeleteWorkshopCache: true,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const listResponse: ServerModsListResponseDto = {
  mods: [modCF],
  launchPreview: {
    modFlag: '-mod=@CF',
    serverModFlag: '',
    combinedArgs: [],
    missingFolderCount: 0,
  },
  updateAvailableCount: 0,
};

const READY: SteamCmdHealthDto = {
  status: 'ready',
  configuredPath: 'x',
  resolvedPath: 'x',
  workshopPathConfigured: true,
  reason: null,
  checkedAt: NOW_ISO,
};

const accepted = { task: {} as BackgroundTaskDto };

function makeTask(overrides: Partial<BackgroundTaskDto> = {}): BackgroundTaskDto {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'mod_batch_download',
    serverId: SERVER_ID,
    label: 'Downloading mods',
    state: 'running',
    progress: { percent: 50, phase: 'downloading' },
    message: null,
    errorCode: null,
    startedAt: NOW_ISO,
    finishedAt: null,
    ...overrides,
  };
}

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({
      servers: [server],
      activeServer: server,
      activeServerId: server.id,
      setActiveServerId: vi.fn(),
      isLoading: false,
      error: null,
    }),
  };
});

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      steam: { ...actual.apiClient.steam, getHealth: vi.fn() },
      tasks: { list: vi.fn(), cancel: vi.fn() },
      mods: {
        ...actual.apiClient.mods,
        list: vi.fn(),
        delete: vi.fn(),
        download: vi.fn(),
        downloadBatch: vi.fn(),
        verify: vi.fn(),
      },
    },
  };
});

describe('ModsView SteamCMD actions', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'info').mockReturnValue('info');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
    vi.mocked(apiClient.mods.list).mockResolvedValue(structuredClone(listResponse));
    vi.mocked(apiClient.mods.delete).mockResolvedValue({ success: true });
    vi.mocked(apiClient.mods.download).mockResolvedValue(accepted);
    vi.mocked(apiClient.mods.downloadBatch).mockResolvedValue(accepted);
    vi.mocked(apiClient.mods.verify).mockResolvedValue(accepted);
    vi.mocked(apiClient.steam.getHealth).mockResolvedValue(READY);
    vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [] });
  });

  const renderView = () =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: {
              queries: { retry: false, gcTime: 0 },
              mutations: { retry: false },
            },
          })
        }
      >
        <ModsView />
      </QueryClientProvider>,
    );

  const readyHeader = async () => {
    renderView();
    const all = await screen.findByRole('button', { name: 'Download / Update All' });
    await waitFor(() => expect(all).toBeEnabled());
    return all;
  };

  describe('disabled reasons', () => {
    it('explains that SteamCMD is unavailable', async () => {
      vi.mocked(apiClient.steam.getHealth).mockResolvedValue({ ...READY, status: 'not_found' });
      renderView();

      const all = await screen.findByRole('button', { name: 'Download / Update All' });

      await waitFor(() => expect(all).toHaveAttribute('aria-disabled', 'true'));
      expect(all).not.toHaveAttribute('disabled');
      expect(screen.getByRole('link', { name: 'Open Steam Settings' })).toHaveAttribute(
        'href',
        '/settings/steam',
      );
      fireEvent.focus(all);
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'SteamCMD is not configured or unavailable. Configure it in Steam Settings.',
      );
      fireEvent.click(all);
      fireEvent.click(screen.getByRole('button', { name: 'Verify Mods' }));
      expect(apiClient.mods.downloadBatch).not.toHaveBeenCalled();
      expect(apiClient.mods.verify).not.toHaveBeenCalled();
    });

    it('explains that the workshop staging path is missing', async () => {
      vi.mocked(apiClient.steam.getHealth).mockResolvedValue({
        ...READY,
        workshopPathConfigured: false,
      });
      renderView();

      const all = await screen.findByRole('button', { name: 'Download / Update All' });

      await waitFor(() =>
        expect(all).toHaveAttribute(
          'title',
          'Workshop Staging Path is not configured. Configure it in Steam Settings.',
        ),
      );
      expect(all).toBeDisabled();
    });
  });

  describe('header actions', () => {
    it('starts a missing-and-outdated batch download', async () => {
      const all = await readyHeader();

      fireEvent.click(all);

      await waitFor(() =>
        expect(apiClient.mods.downloadBatch).toHaveBeenCalledWith(SERVER_ID, {
          scope: 'missing_and_outdated',
        }),
      );
      await waitFor(() => expect(showToast.success).toHaveBeenCalled());
      expect(showToast.info).not.toHaveBeenCalled();
    });

    it('verifies every mod', async () => {
      await readyHeader();

      fireEvent.click(screen.getByRole('button', { name: 'Verify Mods' }));

      await waitFor(() => expect(apiClient.mods.verify).toHaveBeenCalledWith(SERVER_ID, {}));
    });
  });

  describe('row actions', () => {
    const openMenu = async () => {
      await readyHeader();
      fireEvent.click(await screen.findByRole('button', { name: 'Actions for CF' }));
    };

    it('downloads one mod from its row menu', async () => {
      await openMenu();

      fireEvent.click(await screen.findByRole('menuitem', { name: 'Download / Update' }));

      await waitFor(() =>
        expect(apiClient.mods.download).toHaveBeenCalledWith(SERVER_ID, modCF.id),
      );
    });

    it('verifies one mod from its row menu', async () => {
      await openMenu();

      fireEvent.click(await screen.findByRole('menuitem', { name: 'Verify files' }));

      await waitFor(() =>
        expect(apiClient.mods.verify).toHaveBeenCalledWith(SERVER_ID, { modId: modCF.id }),
      );
    });
  });

  describe('running mod task', () => {
    it('shows the progress of a running task of this server', async () => {
      vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [makeTask()] });
      renderView();

      expect(await screen.findByText('Downloading mods')).toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: 'Downloading mods' })).toBeInTheDocument();
    });

    describe('batch progress (AC-19, AC-20, AC-27)', () => {
      const STARTED = new Date(Date.now() - 80_000).toISOString();
      const batchTask = (progress: Partial<BackgroundTaskDto['progress']> = {}) =>
        makeTask({
          message: 'Downloading 1 of 2 mods: CF',
          progress: {
            percent: 40,
            phase: 'downloading',
            currentIndex: 1,
            totalItems: 2,
            items: [
              {
                modId: modCF.id,
                workshopId: '1559212036',
                name: 'CF',
                stage: 'downloading',
                stageStartedAt: STARTED,
              },
              {
                modId: '22222222-2222-4222-8222-222222222299',
                workshopId: '2',
                name: 'Other',
                stage: 'queued',
              },
            ],
            ...progress,
          },
        });

      it('shows the message, current mod, active bar and stage chips', async () => {
        vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [batchTask()] });
        renderView();

        const message = await screen.findByText('Downloading 1 of 2 mods: CF');
        expect(message).toHaveAttribute('aria-live', 'polite');
        expect(message).toHaveAttribute('aria-atomic', 'true');
        const bar = screen.getByRole('progressbar', { name: 'Downloading mods' });
        expect(bar).toHaveAttribute('aria-valuenow', '40');
        expect(bar).toHaveAttribute('aria-valuetext', '40%, in progress');
        expect(screen.getByText('40%')).toBeInTheDocument();
        expect(screen.queryByText('40%, in progress')).not.toBeInTheDocument();
        expect(bar).toHaveAttribute('aria-busy', 'true');
        expect(bar).toHaveClass('h-2');
        expect(screen.getByRole('list', { name: /mods installed/ })).toHaveTextContent('Queued 1');
        expect(screen.getByTitle('Now: CF')).toBeInTheDocument();
      });

      it('shows the stage tag with the elapsed time on the current mod row only', async () => {
        vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [batchTask()] });
        renderView();

        const row = (await screen.findByText('@CF')).closest('tr') as HTMLElement;
        expect(within(row).getByText(/^Downloading, \d+m \d+s$/)).toBeInTheDocument();
        expect(within(row).queryByText(/%/)).not.toBeInTheDocument();
      });

      it('shows no per-mod list in the notice', async () => {
        vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [batchTask()] });
        renderView();
        await screen.findByText('Downloading 1 of 2 mods: CF');

        expect(
          screen.queryByRole('button', { name: /Show mods|Hide mods/ }),
        ).not.toBeInTheDocument();
      });

      it('uses an indeterminate bar only when the percent is null', async () => {
        vi.mocked(apiClient.tasks.list).mockResolvedValue({
          tasks: [batchTask({ percent: null })],
        });
        renderView();

        const bar = await screen.findByRole('progressbar', { name: 'Downloading mods' });
        expect(bar).not.toHaveAttribute('aria-valuenow');
        expect(bar).not.toHaveAttribute('aria-busy');
      });

      it('renders an old payload without items as message and bar only', async () => {
        vi.mocked(apiClient.tasks.list).mockResolvedValue({
          tasks: [makeTask({ message: 'Working' })],
        });
        renderView();

        expect(await screen.findByText('Working')).toBeInTheDocument();
        expect(screen.getByRole('progressbar', { name: 'Downloading mods' })).toBeInTheDocument();
        expect(screen.queryByRole('list', { name: /mods installed/ })).not.toBeInTheDocument();
        expect(screen.queryByTitle(/^Now:/)).not.toBeInTheDocument();
      });
    });

    it('ignores tasks of other servers, other kinds and finished tasks', async () => {
      vi.mocked(apiClient.tasks.list).mockResolvedValue({
        tasks: [
          makeTask({ serverId: 'other' }),
          makeTask({ kind: 'server_update', label: 'Updating server' }),
          makeTask({ state: 'succeeded', label: 'Done task' }),
        ],
      });
      renderView();
      await screen.findByRole('button', { name: 'Download / Update All' });
      await waitFor(() => expect(apiClient.tasks.list).toHaveBeenCalled());

      expect(screen.queryByText('Downloading mods')).not.toBeInTheDocument();
      expect(screen.queryByText('Updating server')).not.toBeInTheDocument();
      expect(screen.queryByText('Done task')).not.toBeInTheDocument();
    });
  });

  describe('remove dialog with workshop cache', () => {
    const openRemove = async () => {
      renderView();
      fireEvent.click(await screen.findByRole('button', { name: 'Actions for CF' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      return screen.findByRole('alertdialog', { name: 'Remove Mod from Server' });
    };
    const cacheBox = (dialog: HTMLElement) =>
      within(dialog).getByRole('checkbox', { name: /Also delete cached Workshop files/ });

    it('removes without touching the cache by default', async () => {
      const dialog = await openRemove();
      expect(cacheBox(dialog)).not.toBeChecked();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Mod' }));

      await waitFor(() => expect(apiClient.mods.delete).toHaveBeenCalledWith(SERVER_ID, modCF.id));
    });

    it('also deletes the cache when the operator ticks the box', async () => {
      const dialog = await openRemove();

      fireEvent.click(cacheBox(dialog));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Mod' }));

      await waitFor(() =>
        expect(apiClient.mods.delete).toHaveBeenCalledWith(SERVER_ID, modCF.id, {
          deleteCache: true,
        }),
      );
    });

    it('resets the cache choice after cancel', async () => {
      const dialog = await openRemove();
      fireEvent.click(cacheBox(dialog));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      fireEvent.click(screen.getByRole('button', { name: 'Actions for CF' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      const reopened = await screen.findByRole('alertdialog', { name: 'Remove Mod from Server' });

      expect(cacheBox(reopened)).not.toBeChecked();
      expect(apiClient.mods.delete).not.toHaveBeenCalled();
    });

    it('hides the cache option for a mod that cannot clear its cache', async () => {
      vi.mocked(apiClient.mods.list).mockResolvedValue({
        ...listResponse,
        mods: [{ ...modCF, canDeleteWorkshopCache: false }],
      });

      const dialog = await openRemove();

      expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    });
  });
});
