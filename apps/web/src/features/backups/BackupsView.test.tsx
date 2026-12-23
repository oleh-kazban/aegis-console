import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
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
    vi.spyOn(apiClient.backups, 'list').mockResolvedValue({ backups: [] });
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
    });
    view();

    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByText('Unreadable')).toBeInTheDocument();
    expect(screen.getByText('Stop the server before backing it up.')).toBeInTheDocument();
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
    vi.spyOn(apiClient.backups, 'list').mockResolvedValue({ backups: [second, backup] });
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
});
