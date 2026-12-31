import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { BackgroundTaskDto, ServerSummaryDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import * as core from '@aegis/web/core';

import { applyTaskProgress } from '../../core/realtime/task-progress.realtime';

import { BackupsView } from './BackupsView';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

const serverId = '11111111-1111-4111-a111-111111111111';
const backup = {
  id: 'backup-20261223-101500-123Z.zip',
  createdAt: '2026-12-23T10:15:00.123Z',
  sizeBytes: 2048,
  fileCount: 7,
  reason: 'manual' as const,
};
const task: BackgroundTaskDto = {
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'server_backup',
  serverId,
  label: 'Backup',
  state: 'running',
  progress: { percent: 40, phase: 'verifying' },
  message: null,
  errorCode: null,
  startedAt: '2026-12-23T10:00:00.000Z',
  finishedAt: null,
};

function mockServer(status: ServerSummaryDto['status'] | null) {
  const server = status && ({ id: serverId, name: 'Chernarus', status } as ServerSummaryDto);
  vi.spyOn(core, 'useActiveServer').mockReturnValue({
    servers: server ? [server] : [],
    activeServer: server,
    isLoading: false,
  } as unknown as ReturnType<typeof core.useActiveServer>);
}

const view = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <BackupsView />
    </QueryClientProvider>,
  );
const createButton = () => screen.findByRole('button', { name: 'Back up now' });

describe('BackupsView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockServer('stopped');
    vi.spyOn(apiClient.backups, 'list').mockResolvedValue({ backups: [], keepLast: null });
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [] });
    vi.spyOn(showToast, 'success').mockImplementation(() => '');
  });

  it('asks for a server when none is registered', async () => {
    mockServer(null);
    view();
    expect(screen.queryByRole('button', { name: 'Back up now' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Backups' })).toBeInTheDocument();
  });

  it('shows the empty state and starts a backup with a toast', async () => {
    const create = vi.spyOn(apiClient.backups, 'create').mockResolvedValue({ task });
    view();

    expect(await screen.findByText('No backups yet')).toBeInTheDocument();
    fireEvent.click(await createButton());

    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    expect(create).toHaveBeenCalledWith(serverId);
  });

  it('reports a refused backup', async () => {
    const failure = new Error('running');
    vi.spyOn(apiClient.backups, 'create').mockRejectedValue(failure);
    const notify = vi.spyOn(core, 'notifyApiError').mockImplementation(() => '');
    view();

    fireEvent.click(await createButton());

    await waitFor(() => expect(notify).toHaveBeenCalledWith(failure, expect.any(String)));
  });

  it('lists backups and disables the action with a reason while the server runs', async () => {
    mockServer('running');
    vi.spyOn(apiClient.backups, 'list').mockResolvedValue({
      backups: [backup, { ...backup, id: 'other', fileCount: null }],
      keepLast: null,
    });
    view();

    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByText('Unreadable')).toBeInTheDocument();
    expect(
      screen.getByText('Stop the server before backing it up or restoring a backup.'),
    ).toBeInTheDocument();
    expect(await createButton()).toBeDisabled();
  });

  it('shows the phase of a running backup and cancels it', async () => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [task] });
    const cancel = vi.spyOn(apiClient.tasks, 'cancel').mockResolvedValue({ success: true });
    view();

    expect(await screen.findByText('Verifying the archive')).toBeInTheDocument();
    expect(await createButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith(task.id));
  });

  it('reloads the list when the backup task ends', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    applyTaskProgress(queryClient, { task: { ...task, state: 'cancelled' } });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['server-backups', serverId] });
  });

  it('offers a retry when the list cannot be loaded', async () => {
    const list = vi.spyOn(apiClient.backups, 'list').mockRejectedValue(new Error('down'));
    view();

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  const second = { ...backup, id: 'backup-20261223-111500-123Z.zip' };
  const listBoth = () =>
    vi
      .spyOn(apiClient.backups, 'list')
      .mockResolvedValue({ backups: [second, backup], keepLast: null });
  const confirmDelete = () => fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

  it('deletes one backup only after the confirmation', async () => {
    listBoth();
    const remove = vi.spyOn(apiClient.backups, 'remove').mockResolvedValue({ deleted: 1 });
    view();
    const rowButtons = () => screen.findAllByRole('button', { name: /^Delete the backup of/ });

    fireEvent.click((await rowButtons())[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click((await rowButtons())[1]);
    expect(screen.getByText(/^Delete the backup of .*\?$/)).toBeInTheDocument();
    confirmDelete();

    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledWith(serverId, [backup.id]);
  });

  it('selects all with the header checkbox and deletes the selection', async () => {
    listBoth();
    const remove = vi.spyOn(apiClient.backups, 'remove').mockResolvedValue({ deleted: 2 });
    view();
    await screen.findAllByRole('checkbox', { name: /^Select the backup of/ });
    const all = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select all backups' });
    const rows = screen.getAllByRole('checkbox', { name: /^Select the backup of/ });

    fireEvent.click(rows[0]);
    expect(all.indeterminate).toBe(true);
    fireEvent.click(rows[0]);
    expect(screen.queryByRole('button', { name: 'Delete selected' })).toBeNull();
    fireEvent.click(all);
    fireEvent.click(all);
    expect(screen.queryByRole('button', { name: 'Delete selected' })).toBeNull();
    fireEvent.click(all);
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
    expect(screen.getByText('Delete 2 backups?')).toBeInTheDocument();
    // Inside the table element a browser lays the bar out as a cell of the first column.
    expect(screen.getByRole('button', { name: 'Delete selected' }).closest('table')).toBeNull();
    confirmDelete();

    await waitFor(() => expect(remove).toHaveBeenCalledWith(serverId, [second.id, backup.id]));
  });

  it('reports a failed delete and reloads the list', async () => {
    const list = listBoth();
    const failure = new Error('locked');
    vi.spyOn(apiClient.backups, 'remove').mockRejectedValue(failure);
    const notify = vi.spyOn(core, 'notifyApiError').mockImplementation(() => '');
    view();

    fireEvent.click((await screen.findAllByRole('button', { name: /^Delete the backup of/ }))[0]);
    confirmDelete();

    await waitFor(() => expect(notify).toHaveBeenCalledWith(failure, 'Could not delete'));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  const restoreRow = () => screen.findByRole('button', { name: /^Restore the backup of/ });
  const confirmRestore = () => screen.getByRole('button', { name: 'Restore' });
  const typeKeyword = (value: string) =>
    fireEvent.change(screen.getByRole('textbox'), { target: { value } });
  const listOne = () =>
    vi.spyOn(apiClient.backups, 'list').mockResolvedValue({ backups: [backup], keepLast: null });

  it('names the server and date and states what a restore does', async () => {
    listOne();
    view();

    fireEvent.click(await restoreRow());

    const dialog = screen.getByRole('alertdialog');
    const date = new Date(backup.createdAt).toLocaleString(document.documentElement.lang);
    expect(dialog).toHaveTextContent(`Restore Chernarus to the backup of ${date}?`);
    expect(dialog).toHaveTextContent(
      'The server files are replaced, including serverDZ.cfg, so passwords, ports and the mission may change.',
    );
    expect(dialog).toHaveTextContent('Files added since the backup are removed.');
    expect(dialog).toHaveTextContent('A safety backup of the current files is taken first.');
  });

  it('restores only after the exact keyword and sends nothing on cancel', async () => {
    listOne();
    const restore = vi.spyOn(apiClient.backups, 'restore');
    view();

    fireEvent.click(await restoreRow());
    for (const value of ['', 'confirm_restore', 'CONFIRM_WIPE']) {
      typeKeyword(value);
      expect(confirmRestore()).toBeDisabled();
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    }
    typeKeyword('CONFIRM_RESTORE');
    expect(confirmRestore()).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(restore).not.toHaveBeenCalled();
  });

  it('starts a restore with a toast and focuses the Cancel of its progress', async () => {
    listOne();
    const running = { ...task, kind: 'server_restore' as const };
    const restore = vi.spyOn(apiClient.backups, 'restore').mockResolvedValue({ task: running });
    view();
    fireEvent.click(await restoreRow());
    typeKeyword('CONFIRM_RESTORE');
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [running] });

    fireEvent.click(confirmRestore());

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(restore).toHaveBeenCalledWith(serverId, backup.id);
    expect(showToast.success).toHaveBeenCalledWith(
      'Restore started',
      'The server cannot be started or changed until it finishes.',
      undefined,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus());
  });

  it('closes the dialog and reports a refused restore', async () => {
    listOne();
    const failure = new Error('gone');
    vi.spyOn(apiClient.backups, 'restore').mockRejectedValue(failure);
    const notify = vi.spyOn(core, 'notifyApiError').mockImplementation(() => '');
    view();
    fireEvent.click(await restoreRow());
    typeKeyword('CONFIRM_RESTORE');

    fireEvent.click(confirmRestore());

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(failure, 'Could not start the restore'),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('labels manual and safety backups', async () => {
    vi.spyOn(apiClient.backups, 'list').mockResolvedValue({
      backups: [
        backup,
        { ...backup, id: 'b', reason: 'pre_restore' },
        { ...backup, id: 'c', reason: 'pre_wipe' },
        { ...backup, id: 'd', reason: 'pre_restart' },
      ],
      keepLast: null,
    });
    view();

    expect(await screen.findByText('Manual')).toBeInTheDocument();
    expect(screen.getByText('Before restore')).toBeInTheDocument();
    expect(screen.getByText('Before wipe')).toBeInTheDocument();
    expect(screen.getByText('Before restart')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Restore the backup of/ })).toHaveLength(4);
  });

  it('disables Restore with a visible reason while the server runs, but not Delete', async () => {
    mockServer('running');
    listOne();
    view();

    const button = await restoreRow();

    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(
      'Stop the server before backing it up or restoring a backup.',
    );
    expect(screen.getByRole('button', { name: /^Delete the backup of/ })).toBeEnabled();
  });

  it.each([
    ['server_restore', 'starting', 'Restoring the backup'],
    ['server_wipe', 'starting', 'Wiping the world'],
    ['server_restore', 'unpacking', 'Unpacking the backup'],
    ['server_restore', 'replacing', 'Replacing server files'],
    ['server_wipe', 'deleting', 'Deleting the world'],
  ] as const)('shows the %s progress in the %s phase', async (kind, phase, title) => {
    listOne();
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [{ ...task, kind, progress: { percent: null, phase } }],
    });
    view();

    expect(await screen.findByRole('progressbar', { name: title })).toBeInTheDocument();
    expect(await restoreRow()).toBeDisabled();
    expect(await createButton()).toBeDisabled();
    expect(screen.getByText('Wait for the restore or wipe to finish.')).toBeInTheDocument();
    const committed = phase === 'replacing' || phase === 'deleting';
    expect(Boolean(screen.queryByRole('button', { name: 'Cancel' }))).toBe(!committed);
  });

  describe('download (DSM-00216)', () => {
    const downloadButtons = () =>
      screen.findAllByRole('button', { name: /^Download the backup of/ });
    const spyOnAnchor = () => {
      const clicked: { href: string; download: string }[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push({ href: this.href, download: this.download });
      });
      return clicked;
    };

    it('asks for a ticket and lets the browser save a file named like the backup', async () => {
      listOne();
      const clicked = spyOnAnchor();
      const ticket = vi
        .spyOn(apiClient.backups, 'createDownloadTicket')
        .mockResolvedValue({ ticket: 'one-time' });
      view();

      fireEvent.click((await downloadButtons())[0]);

      await waitFor(() => expect(clicked).toHaveLength(1));
      expect(ticket).toHaveBeenCalledWith(serverId, backup.id);
      expect(clicked[0].download).toBe(backup.id);
      expect(clicked[0].href).toContain(`/backups/${backup.id}/download?ticket=one-time`);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(showToast.success).not.toHaveBeenCalled();
    });

    it('stays available while the server runs and a file task runs', async () => {
      mockServer('running');
      listOne();
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [task] });
      view();

      expect((await downloadButtons())[0]).toBeEnabled();
      expect((await downloadButtons())[0]).not.toHaveAttribute('aria-disabled', 'true');
    });

    it('marks only the clicked row busy, ignores a repeat and keeps focus', async () => {
      listBoth();
      const ticket = vi
        .spyOn(apiClient.backups, 'createDownloadTicket')
        .mockReturnValue(new Promise(() => undefined));
      view();
      const [first, other] = await downloadButtons();

      first.focus();
      fireEvent.click(first);
      await waitFor(() => expect(first).toHaveAttribute('aria-busy', 'true'));
      fireEvent.click(first);

      expect(ticket).toHaveBeenCalledTimes(1);
      expect(other).not.toHaveAttribute('aria-busy');
      expect(first).toHaveFocus();
    });

    it('reports a failure with a red toast, reloads the list and saves nothing', async () => {
      const list = listOne();
      const clicked = spyOnAnchor();
      const failure = new Error('gone');
      vi.spyOn(apiClient.backups, 'createDownloadTicket').mockRejectedValue(failure);
      const notify = vi.spyOn(core, 'notifyApiError').mockImplementation(() => '');
      view();

      fireEvent.click((await downloadButtons())[0]);

      await waitFor(() => expect(notify).toHaveBeenCalledWith(failure, 'Download failed'));
      await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
      expect(clicked).toEqual([]);
    });

    it('says that archives hold passwords in clear text', async () => {
      view();

      expect(await screen.findByText(/passwords in clear text/)).toBeInTheDocument();
    });
  });

  describe('automatic cleanup (DSM-00220)', () => {
    const listWith = (keepLast: number | null) =>
      vi.spyOn(apiClient.backups, 'list').mockResolvedValue({ backups: [backup], keepLast });
    const cleanupSwitch = () =>
      screen.findByRole('switch', { name: 'Keep only the latest backups' });
    const count = () => screen.getByRole('spinbutton', { name: 'Backups to keep' });
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const type = (value: string) => fireEvent.change(count(), { target: { value } });
    const store = () =>
      vi.spyOn(apiClient.backups, 'setRetention').mockImplementation(async (_id, keepLast) => {
        listWith(keepLast);
        return { keepLast };
      });

    it('is off for an untouched server, without a number field', async () => {
      listWith(null);
      view();

      expect(await cleanupSwitch()).not.toBeChecked();
      expect(screen.queryByRole('spinbutton')).toBeNull();
      expect(screen.getByText('All backups are kept.')).toBeInTheDocument();
    });

    it('states what is deleted once switched on, starting with an empty number', async () => {
      listWith(null);
      view();

      fireEvent.click(await cleanupSwitch());

      expect(count()).toHaveValue(null);
      expect(count()).toHaveAccessibleDescription(
        /older ones of these two kinds are deleted for good\. Saving deletes nothing\..*never deleted or counted/,
      );
    });

    it.each(['1', '1000'])('saves %s with a green toast and keeps showing it', async value => {
      listWith(null);
      const set = store();
      view();
      fireEvent.click(await cleanupSwitch());
      type(value);

      save();

      await waitFor(() => expect(showToast.success).toHaveBeenCalled());
      expect(vi.mocked(showToast.success).mock.calls[0][0]).toBe('Cleanup setting saved');
      expect(set).toHaveBeenCalledWith(serverId, Number(value));
      expect(count()).toHaveValue(Number(value));
    });

    it('switches off and saves "keep all" without a dialog', async () => {
      listWith(5);
      const set = store();
      view();

      expect(await screen.findByRole('spinbutton')).toHaveValue(5);
      fireEvent.click(await cleanupSwitch());
      save();

      await waitFor(() => expect(set).toHaveBeenCalledWith(serverId, null));
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    it.each(['', '0', '-1', '1.5', '1001'])(
      'refuses %j under the field, focuses it and sends nothing',
      async value => {
        listWith(5);
        const set = store();
        const error = vi.spyOn(showToast, 'error').mockImplementation(() => '');
        view();
        await screen.findByRole('spinbutton');
        type(value);

        save();

        expect(await screen.findByText('Enter a whole number from 1 to 1000.')).toBeInTheDocument();
        await waitFor(() => expect(count()).toHaveFocus());
        expect(set).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
      },
    );

    it('shows a server field error under the field, without a toast', async () => {
      listWith(5);
      vi.spyOn(apiClient.backups, 'setRetention').mockRejectedValue(
        new ApiError('Request failed', 400, {
          statusCode: 400,
          error: 'Bad Request',
          errorCode: 'VALIDATION_FAILED',
          message: 'Request failed',
          fieldErrors: { keepLast: { code: 'X_UNKNOWN', message: 'Too big for this server' } },
        }),
      );
      const error = vi.spyOn(showToast, 'error').mockImplementation(() => '');
      view();
      await screen.findByRole('spinbutton');
      type('6');

      save();

      expect(await screen.findByText('Too big for this server')).toBeInTheDocument();
      expect(error).not.toHaveBeenCalled();
    });

    it('reports another failure with a red toast and keeps the typed value', async () => {
      listWith(5);
      const failure = new Error('down');
      vi.spyOn(apiClient.backups, 'setRetention').mockRejectedValue(failure);
      const notify = vi.spyOn(core, 'notifyApiError').mockImplementation(() => '');
      view();
      await screen.findByRole('spinbutton');
      type('6');

      save();

      await waitFor(() => expect(notify).toHaveBeenCalledWith(failure, 'Retention not saved'));
      expect(count()).toHaveValue(6);
    });

    it('sends one request for a form submitted twice', async () => {
      listWith(5);
      const set = vi
        .spyOn(apiClient.backups, 'setRetention')
        .mockReturnValue(new Promise(() => undefined));
      view();
      await screen.findByRole('spinbutton');
      type('6');
      const form = count().closest('form') as HTMLFormElement;

      fireEvent.submit(form);
      fireEvent.submit(form);

      await waitFor(() => expect(set).toHaveBeenCalled());
      expect(set).toHaveBeenCalledTimes(1);
    });

    it('keeps a number typed while the save was in flight', async () => {
      listWith(5);
      let finish: () => void = () => undefined;
      vi.spyOn(apiClient.backups, 'setRetention').mockImplementation(
        (_id, keepLast) =>
          new Promise(resolve => {
            finish = () => {
              listWith(keepLast);
              resolve({ keepLast });
            };
          }),
      );
      view();
      await screen.findByRole('spinbutton');
      type('6');
      save();
      await waitFor(() => expect(apiClient.backups.setRetention).toHaveBeenCalled());
      type('7');

      finish();

      await waitFor(() => expect(showToast.success).toHaveBeenCalled());
      await waitFor(() => expect(apiClient.backups.list).toHaveBeenCalled());
      expect(count()).toHaveValue(7);
    });

    it('offers a retry instead of the form when the setting cannot be loaded', async () => {
      const list = vi.spyOn(apiClient.backups, 'list').mockRejectedValue(new Error('down'));
      view();

      expect(await screen.findByText('Could not load the cleanup setting.')).toBeInTheDocument();
      expect(screen.queryByRole('switch')).toBeNull();
      const retries = screen.getAllByRole('button', { name: 'Try again' });
      listWith(null);
      fireEvent.click(retries[retries.length - 1]);

      expect(await cleanupSwitch()).not.toBeChecked();
      expect(list).toHaveBeenCalled();
    });
  });
});
