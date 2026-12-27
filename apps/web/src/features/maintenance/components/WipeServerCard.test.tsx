import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { BackgroundTaskDto, ServerSummaryDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { i18n } from '../../../core/i18n/i18n';

import { WipeServerCard } from './WipeServerCard';

const serverId = '11111111-1111-4111-a111-111111111111';
const task: BackgroundTaskDto = {
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'server_wipe',
  serverId,
  label: 'Wipe Chernarus',
  state: 'running',
  progress: { percent: 40, phase: 'archiving' },
  message: null,
  errorCode: null,
  startedAt: '2026-12-27T10:00:00.000Z',
  finishedAt: null,
};

const view = (status: ServerSummaryDto['status'] = 'stopped') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <WipeServerCard server={{ id: serverId, name: 'Chernarus', status }} />
    </QueryClientProvider>,
  );
const action = () => screen.getByRole('button', { name: 'Wipe world' });
const running = (overrides: Partial<BackgroundTaskDto> = {}) =>
  vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [{ ...task, ...overrides }] });
/** The dialog's confirm button has the same name as the card's action. */
const confirm = () => screen.getAllByRole('button', { name: 'Wipe world' }).at(-1) as HTMLElement;
const open = () => {
  fireEvent.click(action());
  return screen.getByRole('textbox');
};
const type = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });

describe('WipeServerCard', () => {
  beforeEach(() => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [] });
    vi.spyOn(showToast, 'success').mockImplementation(() => '');
    vi.spyOn(showToast, 'error').mockImplementation(() => '');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  it('names the server and states what is deleted, what stays and that a backup comes first', () => {
    view();
    open();

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Wipe the world of Chernarus?');
    expect(dialog).toHaveTextContent(
      "Bases, vehicles, characters, DayZ's own storage backups and any mod data kept inside storage_* are deleted.",
    );
    expect(dialog).toHaveTextContent(
      'Mod data outside those folders (money, groups, quests, profiles) stays.',
    );
    expect(dialog).toHaveTextContent('A backup is taken first.');
  });

  it('confirms only after the exact keyword, also with Enter', () => {
    const wipe = vi.spyOn(apiClient.backups, 'wipe').mockReturnValue(new Promise(() => undefined));
    view();
    const input = open();

    for (const value of ['', 'confirm_wipe', 'CONFIRM_WIP', 'CONFIRM_RESTORE']) {
      type(value);
      expect(confirm()).toBeDisabled();
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    expect(wipe).not.toHaveBeenCalled();
    type('CONFIRM_WIPE');
    expect(confirm()).toBeEnabled();
  });

  it('sends nothing when the dialog is cancelled and forgets the typed text', () => {
    const wipe = vi.spyOn(apiClient.backups, 'wipe');
    view();
    action().focus();
    open();
    type('CONFIRM_WIPE');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(action()).toHaveFocus();

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(wipe).not.toHaveBeenCalled();
    expect(open()).toHaveValue('');
  });

  it('cannot be closed or confirmed again while the request is pending', async () => {
    const wipe = vi.spyOn(apiClient.backups, 'wipe').mockReturnValue(new Promise(() => undefined));
    view();
    const input = open();
    type('CONFIRM_WIPE');

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(input).toBeDisabled());
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(wipe).toHaveBeenCalledTimes(1);
  });

  it('starts the wipe with a green toast and closes the dialog', async () => {
    const wipe = vi.spyOn(apiClient.backups, 'wipe').mockResolvedValue({ task });
    view();
    open();
    type('CONFIRM_WIPE');
    running();

    fireEvent.click(confirm());

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(wipe).toHaveBeenCalledWith(serverId);
    expect(showToast.success).toHaveBeenCalledWith(
      'Wipe started',
      'The server cannot be started or changed until it finishes.',
      undefined,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus());
  });

  it.each([
    ['en-US', 'Nothing to Wipe'],
    ['uk-UA', 'Нічого очищати'],
  ])('reports a refused wipe in %s with a red toast naming the cause', async (language, title) => {
    await i18n.changeLanguage(language);
    vi.spyOn(apiClient.backups, 'wipe').mockRejectedValue(
      new ApiError('no storage', 422, { errorCode: 'SERVER_WIPE_NOTHING' }),
    );
    view();
    fireEvent.click(screen.getByRole('button', { name: i18n.t('maintenance.wipe.action') }));
    type('CONFIRM_WIPE');

    fireEvent.click(
      screen.getAllByRole('button', { name: i18n.t('maintenance.wipe.action') }).at(-1) as Element,
    );

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(vi.mocked(showToast.error).mock.calls[0]?.[0]).toBe(title);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each(['starting', 'running', 'stopping'] as const)(
    'is disabled with a visible reason while the server is %s',
    status => {
      view(status);

      expect(action()).toBeDisabled();
      expect(action()).toHaveAccessibleDescription('Stop the server before wiping its world.');
    },
  );

  it.each(['server_backup', 'server_restore', 'server_wipe'] as const)(
    'is disabled with a visible reason while a %s runs',
    async kind => {
      running({ kind });
      view();

      expect(
        await screen.findByText('Wait for the backup, restore or wipe to finish.'),
      ).toBeInTheDocument();
      expect(action()).toBeDisabled();
    },
  );

  it('ignores a task of another server and an ended task', async () => {
    const list = running({ serverId: 'other' });
    view();

    await waitFor(() => expect(list).toHaveBeenCalled());

    expect(action()).toBeEnabled();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it.each([
    ['starting', 'Wiping the world'],
    ['scanning', 'Scanning files'],
    ['archiving', 'Archiving files'],
    ['verifying', 'Verifying the archive'],
    ['deleting', 'Deleting the world'],
  ])('titles the progress of the %s phase', async (phase, title) => {
    running({ progress: { percent: null, phase } });
    view();

    expect(await screen.findByRole('progressbar', { name: title })).toBeInTheDocument();
  });

  it('cancels before the deletion with a green toast', async () => {
    running();
    const cancel = vi.spyOn(apiClient.tasks, 'cancel').mockResolvedValue({ success: true });
    view();

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(showToast.success).toHaveBeenCalledWith(
        'Wipe cancelled',
        'Nothing was deleted.',
        undefined,
      ),
    );
    expect(cancel).toHaveBeenCalledWith(task.id);
  });

  it('reports a refused cancel with a red toast', async () => {
    running();
    vi.spyOn(apiClient.tasks, 'cancel').mockRejectedValue(new Error('committed'));
    view();

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
  });

  it('offers no cancel while the world is being deleted', async () => {
    running({ progress: { percent: null, phase: 'deleting' } });
    view();

    await screen.findByRole('progressbar');

    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('keeps focus on the notice when Cancel disappears under it', async () => {
    running();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WipeServerCard server={{ id: serverId, name: 'Chernarus', status: 'stopped' }} />
      </QueryClientProvider>,
    );
    (await screen.findByRole('button', { name: 'Cancel' })).focus();

    client.setQueryData(['tasks'], {
      tasks: [{ ...task, progress: { percent: null, phase: 'deleting' } }],
    });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(screen.getByRole('progressbar'));
  });
});
