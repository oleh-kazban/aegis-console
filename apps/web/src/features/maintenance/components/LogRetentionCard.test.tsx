import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  LOG_RETENTION_DEFAULTS,
  type LogCleanupSummaryDto,
  type LogRetentionPolicyDto,
} from '@aegis/api-contracts';
import { UiMessagesProvider } from '@aegis/ui';

import { maintenanceEnUS } from '../../../core/i18n/locales/en-US/maintenance';
import { maintenanceUkUA } from '../../../core/i18n/locales/uk-UA/maintenance';

import { LogRetentionCard } from './LogRetentionCard';

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

const SERVER_ID = 'srv-1';

const BASE_POLICY: LogRetentionPolicyDto = {
  ...LOG_RETENTION_DEFAULTS,
  enabled: false,
  hotRetentionDays: 7,
  archiveEnabled: true,
  archiveRetentionDays: 30,
  maxArchiveBytes: null,
  maxCrashDumps: 5,
  lastRunAt: null,
  lastRunSummary: null,
  updatedAt: '2026-12-17T00:00:00.000Z',
};

function renderCard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <UiMessagesProvider>
        <LogRetentionCard serverId={SERVER_ID} />
      </UiMessagesProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

describe('LogRetentionCard (DSM-00387)', () => {
  beforeEach(() => {
    toast.mockClear();
    vi.spyOn(apiClient.servers, 'getLogRetention').mockResolvedValue(BASE_POLICY);
    vi.spyOn(apiClient.servers, 'getLogStorage').mockResolvedValue({
      categories: {
        rpt: { fileCount: 4, totalBytes: 20_000 },
        adm: { fileCount: 2, totalBytes: 10_000 },
        script: { fileCount: 1, totalBytes: 5_000 },
        crash: { fileCount: 0, totalBytes: 0 },
        error: { fileCount: 3, totalBytes: 100 },
        warning: { fileCount: 2, totalBytes: 200 },
        info: { fileCount: 1, totalBytes: 300 },
        console: { fileCount: 2, totalBytes: 400 },
        dump: { fileCount: 1, totalBytes: 50_000_000 },
      },
      hot: { fileCount: 8, totalBytes: 50_035_000 },
      archives: { fileCount: 1, totalBytes: 120_000 },
      totalBytes: 50_155_000,
      scannedAt: '2026-12-17T00:00:00.000Z',
    });
    vi.spyOn(apiClient.servers, 'listLogArchives').mockResolvedValue({
      archives: [
        {
          fileName: 'logs-2026-12-10.zip',
          date: '2026-12-10',
          sizeBytes: 120_000,
          createdAt: '2026-12-11T00:00:00.000Z',
          fileCount: 4,
        },
      ],
      totalBytes: 120_000,
    });
    vi.spyOn(apiClient.servers, 'previewLogCleanup').mockResolvedValue({
      serverStopped: true,
      logsToArchiveCount: 3,
      logsToArchiveBytes: 15_000,
      logsToDeleteCount: 0,
      logsToDeleteBytes: 0,
      dumpsToDeleteCount: 0,
      dumpsToDeleteBytes: 0,
      archivesToDeleteCount: 0,
      archivesToDeleteBytes: 0,
      estimatedReclaimableBytes: 13_500,
      skippedActiveFiles: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders storage breakdown, dry-run preview, and saves updated retention policy', async () => {
    const user = userEvent.setup();
    const updateSpy = vi
      .spyOn(apiClient.servers, 'updateLogRetention')
      .mockResolvedValue({ ...BASE_POLICY, enabled: true, hotRetentionDays: 14 });

    renderCard();

    expect(await screen.findByText('Log rotation & archiving')).toBeInTheDocument();
    expect(await screen.findByText(/3 logs to archive/i)).toBeInTheDocument();

    const hotInput = screen.getByLabelText(/keep uncompressed logs/i);
    await user.clear(hotInput);
    await user.type(hotInput, '14');
    await user.click(screen.getByLabelText(/enable automated cleanup/i));

    const saveBtn = screen.getByRole('button', { name: /save policy/i });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        SERVER_ID,
        expect.objectContaining({ enabled: true, hotRetentionDays: 14 }),
      );
    });
  });

  it('runs manual cleanup and supports expanding/deleting historical archives', async () => {
    const user = userEvent.setup();
    const runSpy = vi.spyOn(apiClient.servers, 'runLogCleanup').mockResolvedValue({
      trigger: 'manual',
      completedAt: '2026-12-17T00:05:00.000Z',
      archivedFiles: 3,
      archivesCreated: 1,
      deletedLogs: 3,
      deletedDumps: 0,
      deletedArchives: 0,
      reclaimedBytes: 13_500,
      skippedActiveFiles: 0,
      errors: [],
    });
    const deleteSpy = vi
      .spyOn(apiClient.servers, 'deleteLogArchive')
      .mockResolvedValue({ deleted: true, fileName: 'logs-2026-12-10.zip' });
    const restoreSpy = vi.spyOn(apiClient.servers, 'restoreLogArchive').mockResolvedValue({
      fileName: 'logs-2026-12-10.zip',
      restoredFiles: 2,
      skippedExisting: 0,
      restoredBytes: 50_000,
      restoredFolders: ['profiles'],
      errors: [],
    });

    renderCard();

    const runBtn = await screen.findByRole('button', { name: /run cleanup now/i });
    await user.click(runBtn);
    expect(runSpy).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: /^run cleanup$/i }));

    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledWith(SERVER_ID);
    });

    await user.click(screen.getByRole('button', { name: /historical archives \(1\)/i }));
    expect(await screen.findByText('logs-2026-12-10.zip')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^restore$/i }));
    await user.click(await screen.findByRole('button', { name: /restore logs/i }));
    await waitFor(() => {
      expect(restoreSpy).toHaveBeenCalledWith(SERVER_ID, 'logs-2026-12-10.zip');
    });

    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    await user.click(await screen.findByRole('button', { name: /delete archive/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(SERVER_ID, 'logs-2026-12-10.zip');
    });
  });

  const SUMMARY: LogCleanupSummaryDto = {
    trigger: 'manual',
    completedAt: '2026-12-17T00:05:00.000Z',
    archivedFiles: 0,
    archivesCreated: 0,
    deletedLogs: 0,
    deletedDumps: 0,
    deletedArchives: 0,
    reclaimedBytes: 0,
    skippedActiveFiles: 0,
    errors: [],
  };

  const button = (name: RegExp) => screen.getByRole('button', { name });
  const findButton = (name: RegExp) => screen.findByRole('button', { name });

  async function confirmRun(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await findButton(/run cleanup now/i));
    await user.click(await findButton(/^run cleanup$/i));
  }

  async function openArchives(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await findButton(/historical archives/i));
  }

  it('disables the manual run while there are unsaved changes', async () => {
    const user = userEvent.setup();
    renderCard();
    expect(await findButton(/run cleanup now/i)).toBeEnabled();

    await user.click(screen.getByLabelText(/enable automated cleanup/i));

    expect(button(/run cleanup now/i)).toBeDisabled();
    expect(button(/run cleanup now/i)).toHaveAttribute(
      'title',
      'Save the policy before you run a cleanup.',
    );
  });

  it('does not run when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const runSpy = vi.spyOn(apiClient.servers, 'runLogCleanup');
    renderCard();

    await user.click(await findButton(/run cleanup now/i));
    await user.click(await findButton(/^cancel$/i));

    expect(screen.queryByText('Run log cleanup now?')).not.toBeInTheDocument();
    expect(runSpy).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a summary of what was removed',
      { archivedFiles: 2, deletedLogs: 3 },
      'success',
      /^Archived 2 logs, deleted 1 logs/,
    ],
    ['that nothing matched', {}, 'success', /^No files matched/],
    ['the number of warnings', { errors: ['locked'] }, 'warning', /1 warning/],
  ])('toasts %s after a run', async (_label, change, type, description) => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'runLogCleanup').mockResolvedValue({ ...SUMMARY, ...change });
    renderCard();

    await confirmRun(user);

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type, description: expect.stringMatching(description) }),
      ),
    );
  });

  it('raises an error toast and closes the dialog when a run fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'runLogCleanup').mockRejectedValue(new Error('boom'));
    renderCard();

    await confirmRun(user);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Run log cleanup now?')).not.toBeInTheDocument());
  });

  it('shows the errors of the last run, five at most', async () => {
    vi.spyOn(apiClient.servers, 'getLogRetention').mockResolvedValue({
      ...BASE_POLICY,
      lastRunAt: SUMMARY.completedAt,
      lastRunSummary: {
        ...SUMMARY,
        trigger: 'daily_sweep',
        errors: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'],
      },
    });
    renderCard();

    expect(await screen.findByText('The last run had 6 errors')).toBeInTheDocument();
    expect(screen.getByText(/\(daily sweep\)/)).toBeInTheDocument();
    expect(screen.getByText('e5')).toBeInTheDocument();
    expect(screen.queryByText('e6')).not.toBeInTheDocument();
  });

  it('shows an error with retry when the policy cannot be loaded, then recovers', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'getLogRetention')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(BASE_POLICY);
    renderCard();

    expect(
      await screen.findByText('The log retention policy could not be loaded.'),
    ).toBeInTheDocument();
    await user.click(button(/retry/i));

    expect(await findButton(/save policy/i)).toBeInTheDocument();
  });

  it('shows an error with retry, not an empty list, when archives cannot be loaded', async () => {
    const user = userEvent.setup();
    const listSpy = vi
      .spyOn(apiClient.servers, 'listLogArchives')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue({ archives: [], totalBytes: 0 });
    renderCard();

    expect(await screen.findByText('Log archives could not be loaded.')).toBeInTheDocument();
    await user.click(button(/retry/i));
    await openArchives(user);

    expect(await screen.findByText('No log archives created yet.')).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(2);
  });

  it.each([
    [/keep uncompressed logs/i, '0'],
    [/keep \.zip archives/i, '1.5'],
    [/max archive storage/i, '1'],
    [/keep latest crash dumps/i, '999999'],
  ])('shows an inline error for %s = %s and does not save', async (label, value) => {
    const user = userEvent.setup();
    const updateSpy = vi.spyOn(apiClient.servers, 'updateLogRetention');
    vi.spyOn(apiClient.servers, 'getLogRetention').mockResolvedValue({
      ...BASE_POLICY,
      archiveRetentionDays: null,
    });
    renderCard();
    await findButton(/save policy/i);

    const input = screen.getByLabelText(label);
    await user.clear(input);
    await user.type(input, value);
    await user.click(button(/save policy/i));

    await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'));
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('drops invalid text of archive fields when archiving is turned off, so save works', async () => {
    const user = userEvent.setup();
    const updateSpy = vi
      .spyOn(apiClient.servers, 'updateLogRetention')
      .mockResolvedValue({ ...BASE_POLICY, archiveEnabled: false });
    renderCard();
    await findButton(/save policy/i);

    for (const label of [/keep \.zip archives/i, /max archive storage/i]) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), '1.5');
    }
    await user.click(screen.getByLabelText(/compress old logs/i));
    await user.click(button(/save policy/i));

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(
        SERVER_ID,
        expect.objectContaining({
          archiveEnabled: false,
          archiveRetentionDays: 30,
          maxArchiveBytes: null,
        }),
      ),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ type: 'success', title: 'Log retention policy saved' }),
    );
  });

  it('keeps valid archive values and saves the run toggles and size cap in bytes', async () => {
    const user = userEvent.setup();
    const updateSpy = vi
      .spyOn(apiClient.servers, 'updateLogRetention')
      .mockResolvedValue(BASE_POLICY);
    vi.spyOn(apiClient.servers, 'getLogRetention').mockResolvedValue({
      ...BASE_POLICY,
      enabled: true,
      maxArchiveBytes: 100 * 1024 * 1024,
    });
    renderCard();
    await findButton(/save policy/i);

    expect(screen.getByLabelText(/max archive storage/i)).toHaveValue(100);
    await user.click(screen.getByLabelText(/run when server stops/i));
    await user.click(screen.getByLabelText(/daily background sweep/i));
    const archiveToggle = screen.getByLabelText(/compress old logs/i);
    await user.click(archiveToggle);
    await user.click(archiveToggle);
    await user.click(button(/save policy/i));

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(
        SERVER_ID,
        expect.objectContaining({
          runOnStop: !BASE_POLICY.runOnStop,
          dailySweepEnabled: !BASE_POLICY.dailySweepEnabled,
          maxArchiveBytes: 100 * 1024 * 1024,
        }),
      ),
    );
  });

  it('raises an error toast when the save fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'updateLogRetention').mockRejectedValue(new ApiError('boom', 500));
    renderCard();
    await findButton(/save policy/i);

    await user.click(screen.getByLabelText(/enable automated cleanup/i));
    await user.click(button(/save policy/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('shows a rejected field inline without a toast', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'updateLogRetention').mockRejectedValue(
      new ApiError('Validation failed', 400, {
        fieldErrors: { hotRetentionDays: { code: 'X_UNKNOWN', message: 'Server says no' } },
      }),
    );
    renderCard();
    await findButton(/save policy/i);

    await user.click(screen.getByLabelText(/enable automated cleanup/i));
    await user.click(button(/save policy/i));

    expect(await screen.findByText('Server says no')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('tells when nothing is eligible and how many active files are protected', async () => {
    vi.spyOn(apiClient.servers, 'previewLogCleanup').mockResolvedValue({
      serverStopped: false,
      logsToArchiveCount: 0,
      logsToArchiveBytes: 0,
      logsToDeleteCount: 0,
      logsToDeleteBytes: 0,
      dumpsToDeleteCount: 0,
      dumpsToDeleteBytes: 0,
      archivesToDeleteCount: 0,
      archivesToDeleteBytes: 0,
      estimatedReclaimableBytes: 0,
      skippedActiveFiles: 2,
    });
    renderCard();

    expect(await screen.findByText(/no files are currently eligible/i)).toBeInTheDocument();
    expect(
      screen.getByText(/2 files are protected while a server using these folders is running/),
    ).toBeInTheDocument();
  });

  it('does not restore or delete when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const restoreSpy = vi.spyOn(apiClient.servers, 'restoreLogArchive');
    const deleteSpy = vi.spyOn(apiClient.servers, 'deleteLogArchive');
    renderCard();
    await openArchives(user);

    for (const [open, title] of [
      [/^restore$/i, /^Restore "logs-2026-12-10\.zip"/],
      [/^delete$/i, /^Delete archive "logs-2026-12-10\.zip"/],
    ]) {
      await user.click(button(open));
      expect(await screen.findByText(title)).toBeInTheDocument();
      await user.click(button(/^cancel$/i));
      expect(screen.queryByText(title)).not.toBeInTheDocument();
    }
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it.each([
    [0, 3, /^All files from this archive are already present/],
    [1, 2, /skipped 2 already present/],
    [1, 0, /The archive was kept intact/],
  ])(
    'toasts the result of a restore (%i restored, %i skipped)',
    async (restored, skipped, text) => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.servers, 'restoreLogArchive').mockResolvedValue({
        fileName: 'logs-2026-12-10.zip',
        restoredFiles: restored,
        skippedExisting: skipped,
        restoredBytes: 10,
        restoredFolders: restored ? ['profiles'] : [],
        errors: [],
      });
      renderCard();
      await openArchives(user);

      await user.click(button(/^restore$/i));
      await user.click(await findButton(/restore logs/i));

      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'success', description: expect.stringMatching(text) }),
        ),
      );
    },
  );

  it.each(['Error', 'Warning', 'Info', 'Console/engine'])(
    'shows a %s chip with count and size',
    async label => {
      renderCard();

      expect((await screen.findByText(label)).parentElement).toHaveTextContent(/[1-3] · \d+ B/);
    },
  );

  it('orders the chips from RPT to dumps', async () => {
    renderCard();
    const chips = (await screen.findByText('Console/engine')).parentElement?.parentElement;

    expect(chips).toHaveTextContent(
      /RPT.*ADM.*Script.*Crash.*Error.*Warning.*Info.*Console\/engine.*Dumps/,
    );
  });

  it('keeps all nine chips at zero when neither folder holds a log', async () => {
    const empty = { fileCount: 0, totalBytes: 0 };
    vi.spyOn(apiClient.servers, 'getLogStorage').mockResolvedValue({
      categories: {
        rpt: empty,
        adm: empty,
        script: empty,
        crash: empty,
        error: empty,
        warning: empty,
        info: empty,
        console: empty,
        dump: empty,
      },
      hot: empty,
      archives: empty,
      totalBytes: 0,
      scannedAt: '2026-12-17T00:00:00.000Z',
    });
    renderCard();

    const chips = (await screen.findByText('Console/engine')).parentElement?.parentElement;

    expect(chips?.children).toHaveLength(9);
    for (const chip of chips?.children ?? []) {
      expect(chip).toHaveTextContent('0 · 0 B');
    }
  });

  it('names both folders and the new log types, not only profiles/', async () => {
    renderCard();

    expect(
      await screen.findByText(
        /from profiles\/ and the server install folder \(.*error, warning, info, server_console\.log, filesystem\.log\)/,
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Active logs')).toBeInTheDocument();
    expect(screen.queryByText(/active profiles/i)).not.toBeInTheDocument();
    expect(screen.getByText(/does not apply to server_console\.log/i)).toBeInTheDocument();
    expect(
      screen.getByText(/counted across profiles\/ and the server install/i),
    ).toBeInTheDocument();
  });

  it('says in the run confirmation that server_console.log ignores age', async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(await findButton(/run cleanup now/i));

    expect(
      await screen.findByText(/server_console\.log is removed at any age/),
    ).toBeInTheDocument();
  });

  it('says protected files belong to any server using the folders', async () => {
    const preview = await apiClient.servers.previewLogCleanup(SERVER_ID);
    vi.spyOn(apiClient.servers, 'previewLogCleanup').mockResolvedValue({
      ...preview,
      serverStopped: false,
      skippedActiveFiles: 2,
    });
    renderCard();

    expect(
      await screen.findByText(/while a server using these folders is running/),
    ).toBeInTheDocument();
  });

  async function restoreWith(
    result: Partial<Awaited<ReturnType<typeof apiClient.servers.restoreLogArchive>>>,
  ) {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'restoreLogArchive').mockResolvedValue({
      fileName: 'logs-2026-12-10.zip',
      restoredFiles: 0,
      skippedExisting: 0,
      restoredBytes: 0,
      restoredFolders: [],
      errors: [],
      ...result,
    });
    renderCard();
    await openArchives(user);
    await user.click(button(/^restore$/i));
    expect(
      await screen.findByText(
        /back into the folder it came from: profiles\/ or the server install/,
      ),
    ).toBeInTheDocument();
    await user.click(button(/restore logs/i));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
  }

  it.each([
    [['profiles'], /into profiles\/\./],
    [['install'], /into the server install folder\./],
    [['install', 'profiles'], /into profiles\/ and the server install folder\./],
  ] as const)('names the folders restored to: %j', async (folders, text) => {
    await restoreWith({ restoredFiles: 2, restoredFolders: [...folders] });

    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success', description: expect.stringMatching(text) }),
    );
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining('/logs') }),
    );
  });

  it.each([
    [1, 0, 'Restored 1, already present 0, failed 2.'],
    [0, 3, 'Restored 0, already present 3, failed 2.'],
  ])(
    'warns about a partly failed restore (%i restored, %i present)',
    async (restored, skipped, counts) => {
      await restoreWith({
        restoredFiles: restored,
        skippedExisting: skipped,
        errors: ['a', 'b'],
      });

      expect(toast).toHaveBeenCalledWith({
        type: 'warning',
        title: 'Archive partly restored',
        description: expect.stringContaining(counts),
      });
    },
  );

  it('raises a red toast when nothing was restored because of errors', async () => {
    await restoreWith({ errors: ['a'] });

    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'danger' }));
    expect(screen.queryByText(/^Restore "/)).not.toBeInTheDocument();
  });

  it.each([
    ['restoreLogArchive', /^restore$/i, /restore logs/i],
    ['deleteLogArchive', /^delete$/i, /delete archive/i],
  ] as const)('raises an error toast when %s fails', async (method, open, confirm) => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, method).mockRejectedValue(new Error('boom'));
    renderCard();
    await openArchives(user);

    await user.click(button(open));
    await user.click(await findButton(confirm));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('downloads an archive and raises an error toast when the download fails', async () => {
    const user = userEvent.setup();
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:zip');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const downloadSpy = vi
      .spyOn(apiClient.servers, 'downloadLogArchive')
      .mockResolvedValueOnce({ blob: new Blob(['zip']), fileName: 'logs-2026-12-10.zip' })
      .mockRejectedValueOnce(new Error('boom'));
    renderCard();
    await openArchives(user);
    expect(screen.getByRole('cell', { name: '4' })).toBeInTheDocument();

    await user.click(button(/^download$/i));
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    expect(downloadSpy).toHaveBeenCalledWith(SERVER_ID, 'logs-2026-12-10.zip');
    expect(toast.error).not.toHaveBeenCalled();

    await user.click(button(/^download$/i));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('shows a dash for an unreadable archive and collapses the list again', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.servers, 'listLogArchives').mockResolvedValue({
      archives: [
        {
          fileName: 'logs-2026-12-10.zip',
          date: '2026-12-10',
          sizeBytes: 1,
          createdAt: '2026-12-11T00:00:00.000Z',
          fileCount: null,
        },
      ],
      totalBytes: 1,
    });
    renderCard();
    await openArchives(user);
    expect(screen.getByRole('cell', { name: '—' })).toBeInTheDocument();

    await openArchives(user);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  describe('opened with #log-retention (DSM-00388)', () => {
    afterEach(() => {
      window.history.replaceState(null, '', '/');
    });

    const open = (hash: string) => window.history.replaceState(null, '', `/maintenance${hash}`);
    const toggle = () => screen.getByLabelText(/enable automated cleanup/i);
    const scrollSpy = () => vi.spyOn(HTMLElement.prototype, 'scrollIntoView');

    it('scrolls to the card and focuses its first toggle once all card data has loaded', async () => {
      open('#log-retention');
      const scroll = scrollSpy();
      let finishStorage: () => void = () => undefined;
      const storage = await apiClient.servers.getLogStorage(SERVER_ID);
      vi.spyOn(apiClient.servers, 'getLogStorage').mockReturnValue(
        new Promise(resolve => {
          finishStorage = () => resolve(storage);
        }),
      );
      renderCard();

      // Everything but the storage breakdown is there: too early to scroll.
      await screen.findByText(/3 logs to archive/i);
      await findButton(/historical archives/i);
      expect(scroll).not.toHaveBeenCalled();
      expect(document.body).toHaveFocus();

      finishStorage();

      await waitFor(() => expect(toggle()).toHaveFocus());
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
      expect(scroll.mock.contexts[0]).toHaveProperty('id', 'log-retention');
    });

    it('waits for other queries of the page, which can still move the card', async () => {
      open('#log-retention');
      const scroll = scrollSpy();
      let finish: () => void = () => undefined;
      const queryClient = renderCard();
      // Stands in for another card of the page that is still loading.
      const other = queryClient.query({
        queryKey: ['unrelated'],
        queryFn: () =>
          new Promise<null>(resolve => {
            finish = () => resolve(null);
          }),
      });

      await screen.findByText(/3 logs to archive/i);
      await findButton(/historical archives/i);
      await waitFor(() => expect(queryClient.isFetching()).toBe(1));
      expect(scroll).not.toHaveBeenCalled();

      await act(async () => {
        finish();
        await other;
      });

      await waitFor(() => expect(toggle()).toHaveFocus());
      expect(scroll).toHaveBeenCalledTimes(1);
    });

    it.each(['', '#player-warnings'])(
      'neither scrolls nor takes focus with the hash "%s"',
      async hash => {
        open(hash);
        const scroll = scrollSpy();
        const queryClient = renderCard();

        await screen.findByText(/3 logs to archive/i);
        await findButton(/historical archives/i);
        await waitFor(() => expect(queryClient.isFetching()).toBe(0));

        expect(scroll).not.toHaveBeenCalled();
        expect(document.body).toHaveFocus();
      },
    );

    it('does not scroll or move focus again after a save or a refetch', async () => {
      open('#log-retention');
      const user = userEvent.setup();
      const scroll = scrollSpy();
      const updateSpy = vi
        .spyOn(apiClient.servers, 'updateLogRetention')
        .mockResolvedValue({ ...BASE_POLICY, hotRetentionDays: 14 });
      const queryClient = renderCard();
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));

      const input = screen.getByLabelText(/keep uncompressed logs/i);
      await user.clear(input);
      await user.type(input, '14');
      await user.click(button(/save policy/i));
      await waitFor(() => expect(updateSpy).toHaveBeenCalled());
      await act(() => queryClient.refetchQueries());

      expect(scroll).toHaveBeenCalledTimes(1);
      expect(toggle()).not.toHaveFocus();
    });
  });
});

describe('log retention texts (DSM-00441)', () => {
  // Plural forms differ per language, so the suffix is not part of the key.
  const keys = (node: object, prefix = ''): string[] =>
    Object.entries(node).flatMap(([key, value]) =>
      typeof value === 'object'
        ? keys(value, `${prefix}${key}.`)
        : [`${prefix}${key.replace(/_(one|few|many|other)$/, '')}`],
    );

  it('has the same keys in uk-UA as in en-US', () => {
    expect(new Set(keys(maintenanceUkUA.logRetention))).toEqual(
      new Set(keys(maintenanceEnUS.logRetention)),
    );
  });
});
