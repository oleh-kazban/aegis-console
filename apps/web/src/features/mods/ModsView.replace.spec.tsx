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
const NOW_ISO = '2026-12-23T10:00:00.000Z';

const serverState = vi.hoisted(() => ({ status: 'stopped' as 'stopped' | 'running' }));

const server = (): ServerSummaryDto => ({
  id: SERVER_ID,
  name: 'DayZ Chernarus',
  description: null,
  status: serverState.status,
  gamePort: 2302,
  queryPort: 27016,
  rconPort: 2310,
  isDefault: true,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
});

const mod = (n: number, overrides: Partial<ServerModDto> = {}): ServerModDto => ({
  id: `22222222-2222-4222-8222-22222222222${n}`,
  serverId: SERVER_ID,
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: String(1000 + n),
  workshopUrl: null,
  folderName: `@Mod${n}`,
  name: `Mod${n}`,
  sizeBytes: 1024,
  remoteUpdatedAt: NOW_ISO,
  remoteCheckedAt: null,
  syncedWorkshopUpdatedAt: NOW_ISO,
  lastSyncedAt: NOW_ISO,
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: n,
  canDeleteWorkshopCache: true,
  installStatus: 'installed',
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
  ...overrides,
});

const realA = mod(1, { installStatus: 'real_folder' });
const realB = mod(2, { installStatus: 'real_folder' });
const linked = mod(3);
const localReal = mod(4, { sourceType: 'local', workshopId: null, syncStatus: 'local' });

const listOf = (mods: ServerModDto[]): ServerModsListResponseDto => ({
  mods,
  launchPreview: { modFlag: '', serverModFlag: '', combinedArgs: [], missingFolderCount: 0 },
  updateAvailableCount: 0,
});

const READY: SteamCmdHealthDto = {
  status: 'ready',
  configuredPath: 'x',
  resolvedPath: 'x',
  workshopPathConfigured: true,
  reason: null,
  checkedAt: NOW_ISO,
};

const runningTask: BackgroundTaskDto = {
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
};

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({
      servers: [server()],
      activeServer: server(),
      activeServerId: SERVER_ID,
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
      mods: { ...actual.apiClient.mods, list: vi.fn(), replaceRealFolders: vi.fn() },
    },
  };
});

describe('ModsView real folder replace', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    serverState.status = 'stopped';
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
    vi.mocked(apiClient.mods.list).mockResolvedValue(listOf([realA, realB, linked, localReal]));
    vi.mocked(apiClient.mods.replaceRealFolders).mockResolvedValue({
      results: [
        { modId: realA.id, name: 'Mod1', folderName: '@Mod1', outcome: 'replaced' },
        { modId: realB.id, name: 'Mod2', folderName: '@Mod2', outcome: 'replaced' },
      ],
    });
    vi.mocked(apiClient.steam.getHealth).mockResolvedValue(READY);
    vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [] });
  });

  const renderView = () =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
          })
        }
      >
        <ModsView />
      </QueryClientProvider>,
    );

  const bannerButton = () => screen.findByRole('button', { name: 'Back up and replace...' });

  it('shows the banner with the count of Workshop real folders after a load', async () => {
    renderView();

    expect(await bannerButton()).toBeEnabled();
    expect(
      screen.getByText('2 mods have real folders in the server directory instead of links.'),
    ).toBeInTheDocument();
  });

  it('shows no banner when no mod has a real folder', async () => {
    vi.mocked(apiClient.mods.list).mockResolvedValue(listOf([linked, localReal]));
    renderView();

    await screen.findByText('@Mod3');
    expect(screen.queryByText('Real folders block Workshop links')).not.toBeInTheDocument();
  });

  it('opens one confirmation listing every affected folder and sends nothing yet', async () => {
    renderView();

    fireEvent.click(await bannerButton());

    const dialog = await screen.findByRole('alertdialog', { hidden: true });
    expect(within(dialog).getByText('@Mod1')).toBeInTheDocument();
    expect(within(dialog).getByText('@Mod2')).toBeInTheDocument();
    expect(within(dialog).queryByText('@Mod3')).not.toBeInTheDocument();
    expect(apiClient.mods.replaceRealFolders).not.toHaveBeenCalled();
  });

  it('changes nothing when the dialog is cancelled', async () => {
    renderView();
    fireEvent.click(await bannerButton());

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog', { hidden: true })).toBeNull());
    expect(apiClient.mods.replaceRealFolders).not.toHaveBeenCalled();
  });

  it('sends the ids of all real folders on confirm, closes the dialog and shows a green toast', async () => {
    renderView();
    fireEvent.click(await bannerButton());

    fireEvent.click(await screen.findByRole('button', { name: 'Back up and replace' }));

    await waitFor(() =>
      expect(apiClient.mods.replaceRealFolders).toHaveBeenCalledWith(SERVER_ID, {
        modIds: [realA.id, realB.id],
      }),
    );
    await waitFor(() =>
      expect(showToast.success).toHaveBeenCalledWith('2 folders backed up and replaced', undefined),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog', { hidden: true })).toBeNull());
  });

  it('offers the row action only for the Workshop mod with a real folder and replaces just that mod', async () => {
    renderView();
    await screen.findByText('@Mod1');

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Mod3' }));
    expect(screen.queryByRole('menuitem', { name: 'Back up and replace...' })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Mod4' }));
    expect(screen.queryByRole('menuitem', { name: 'Back up and replace...' })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Mod2' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Back up and replace...' }));
    const dialog = await screen.findByRole('alertdialog', { hidden: true });
    expect(within(dialog).getByText('@Mod2')).toBeInTheDocument();
    expect(within(dialog).queryByText('@Mod1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back up and replace' }));

    await waitFor(() =>
      expect(apiClient.mods.replaceRealFolders).toHaveBeenCalledWith(SERVER_ID, {
        modIds: [realB.id],
      }),
    );
  });

  // 201 rows: close to 6 s under coverage load.
  it('sends at most 200 real folders from the banner and tells how many remain', async () => {
    const many = Array.from({ length: 201 }, (_, i) =>
      mod(i + 10, {
        id: `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`,
        folderName: `@Many${i}`,
        name: `Many${i}`,
        installStatus: 'real_folder',
      }),
    );
    vi.mocked(apiClient.mods.list).mockResolvedValue(listOf(many));
    vi.mocked(apiClient.mods.replaceRealFolders).mockResolvedValue({
      results: [
        { modId: many[0]?.id ?? '', name: 'Many0', folderName: '@Many0', outcome: 'replaced' },
      ],
    });
    renderView();
    fireEvent.click(await bannerButton());

    const dialog = await screen.findByRole('alertdialog', { hidden: true });
    expect(
      within(dialog).getByText(/This run handles the first 200 folders\. 1 more stay listed/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back up and replace' }));

    await waitFor(() => expect(apiClient.mods.replaceRealFolders).toHaveBeenCalledTimes(1));
    const [, body] = vi.mocked(apiClient.mods.replaceRealFolders).mock.calls[0] ?? [];
    expect(body?.modIds).toHaveLength(200);
    expect(body?.modIds[0]).toBe(many[0]?.id);
    await waitFor(() =>
      expect(showToast.success).toHaveBeenCalledWith(
        '1 folders backed up and replaced',
        '1 more real folders remain.',
      ),
    );
  }, 20_000);

  it('shows the Real folder tag on the rows', async () => {
    renderView();
    const row = (await screen.findByText('@Mod1')).closest('tr') as HTMLElement;

    expect(within(row).getByText('Real folder')).toBeInTheDocument();
  });

  it('disables the banner button with a reason while the server is active', async () => {
    serverState.status = 'running';
    renderView();

    const button = await bannerButton();
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Stop the server to replace folders.');
  });

  it('disables the banner button with a reason while a mod task runs', async () => {
    vi.mocked(apiClient.tasks.list).mockResolvedValue({ tasks: [runningTask] });
    renderView();

    await screen.findByText('Downloading mods');
    await waitFor(async () => expect(await bannerButton()).toBeDisabled());
    expect(await bannerButton()).toHaveAttribute('title', 'A SteamCMD task is running.');
  });
});
