import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { OperatorDto, SessionDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { UnsavedChangesScope } from '@aegis/web/core';

import { OperatorsView } from './OperatorsView';

vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useBlocker: () => ({ status: 'idle' }),
}));

vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const PASSWORD = 'Temp-Secret-99!';

const operator = (username: string, patch: Partial<OperatorDto> = {}): OperatorDto => ({
  id: `id-${username}`,
  username,
  displayName: null,
  role: 'admin',
  disabled: false,
  mustChangePassword: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
  ...patch,
});
const owner = operator('owner', {
  role: 'root',
  displayName: 'The Owner',
  lastLoginAt: '2026-02-01T00:00:00.000Z',
});
const session = (id: string, ip: string): SessionDto => ({
  id,
  userAgent: null,
  ipAddress: ip,
  deviceSummary: 'Firefox on Linux',
  lastActiveAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  expiresAt: new Date().toISOString(),
  isCurrent: false,
});

const list = (...operators: OperatorDto[]) =>
  vi.spyOn(apiClient.operators, 'list').mockResolvedValue({ operators });

function renderView() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <UnsavedChangesScope>
        <OperatorsView />
      </UnsavedChangesScope>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

const rowOf = async (username: string) =>
  (await screen.findByText(username)).closest('tr') as HTMLElement;
const choose = async (username: string, item: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${username}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const confirmation = () => screen.getByRole('alertdialog');
const press = (container: HTMLElement, name: string) =>
  fireEvent.click(within(container).getByRole('button', { name }));

describe('OperatorsView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  describe('list (AC-1)', () => {
    it('shows role, status and sign-in of each account, with no menu on root', async () => {
      list(
        owner,
        operator('active'),
        operator('off', { disabled: true, mustChangePassword: true }),
        operator('new', { mustChangePassword: true }),
      );
      renderView();

      const root = await rowOf('owner');
      expect(root).toHaveTextContent('The Owner');
      expect(within(root).queryByRole('button')).not.toBeInTheDocument();
      expect(root).not.toHaveTextContent('Never');
      expect(await rowOf('active')).toHaveTextContent('Active');
      expect(await rowOf('active')).toHaveTextContent('Never');
      expect(await rowOf('off')).toHaveTextContent('Disabled');
      expect(await rowOf('off')).toHaveTextContent('Temporary password');
      expect(await rowOf('new')).not.toHaveTextContent('Active');
    });

    it('keeps the root row and explains the empty state with no admins', async () => {
      list(owner);
      renderView();

      expect(await screen.findByText('owner')).toBeInTheDocument();
      expect(screen.getByText(/No administrators yet/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /create admin/i })).toBeEnabled();
    });

    it('shows a notice with Retry and no toast when the list fails', async () => {
      const spy = vi
        .spyOn(apiClient.operators, 'list')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ operators: [owner] });
      renderView();

      expect(await screen.findByText('Could not load operators')).toBeInTheDocument();
      expect(showToast.error).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByText('owner')).toBeInTheDocument();
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  describe('create (AC-4, AC-5, AC-6)', () => {
    const open = async (username: string) => {
      fireEvent.click(await screen.findByRole('button', { name: /create admin/i }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: username } });
      press(dialog, 'Create');
    };
    const created = () =>
      vi.spyOn(apiClient.operators, 'create').mockResolvedValue({
        operator: operator('helper', { mustChangePassword: true }),
        temporaryPassword: PASSWORD,
      });

    it.each(['', 'ab', 'a'.repeat(33), 'bad name'])(
      'shows an inline error for %j and sends nothing',
      async username => {
        list(owner);
        const create = created();
        renderView();

        await open(username);

        expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true');
        expect(create).not.toHaveBeenCalled();
      },
    );

    it('shows a taken username under the field with no toast', async () => {
      list(owner);
      vi.spyOn(apiClient.operators, 'create').mockRejectedValue(
        new ApiError('taken', 409, {
          errorCode: 'AUTH_USERNAME_TAKEN',
          fieldErrors: { username: { code: 'AUTH_USERNAME_TAKEN', message: 'taken' } },
        }),
      );
      renderView();

      await open('helper');

      expect(await screen.findByText('This username is already taken')).toBeInTheDocument();
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('raises a red toast on another failure and keeps the dialog with the typed name', async () => {
      list(owner);
      vi.spyOn(apiClient.operators, 'create').mockRejectedValue(new Error('offline'));
      renderView();

      await open('helper');

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(screen.getByLabelText('Username')).toHaveValue('helper');
    });

    it('asks before discarding a typed name, and keeps or closes the dialog as answered', async () => {
      list(owner);
      renderView();
      fireEvent.click(await screen.findByRole('button', { name: /create admin/i }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText('Username'), { target: { value: 'helper' } });

      press(dialog, 'Cancel');
      expect(confirmation()).toHaveTextContent('Discard unsaved changes?');
      press(confirmation(), 'Keep editing');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(screen.getByLabelText('Username')).toHaveValue('helper');

      press(dialog, 'Cancel');
      press(confirmation(), 'Discard changes');

      await waitFor(() => expect(screen.queryByLabelText('Username')).not.toBeInTheDocument());
    });

    it('closes an untouched dialog at once on Cancel', async () => {
      list(owner);
      renderView();
      fireEvent.click(await screen.findByRole('button', { name: /create admin/i }));

      press(screen.getByRole('dialog'), 'Cancel');

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('shows the password once, with a green toast, and drops it on Done', async () => {
      const listing = list(owner);
      created();
      renderView();

      await open('helper');

      const field = await screen.findByLabelText('Temporary password');
      expect(field).toHaveValue(PASSWORD);
      expect(field).toHaveAttribute('readonly');
      expect(showToast.success).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(vi.mocked(showToast.success).mock.calls)).not.toContain(PASSWORD);
      expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(PASSWORD);
      expect(listing).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(screen.queryByDisplayValue(PASSWORD)).not.toBeInTheDocument();
    });

    describe('copy (AC-7)', () => {
      const openPassword = async () => {
        list(owner);
        created();
        renderView();
        await open('helper');
        await screen.findByLabelText('Temporary password');
      };
      const copy = () => fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

      it('reports success only after the text was copied', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText },
        });
        await openPassword();
        vi.mocked(showToast.success).mockClear();

        copy();

        expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
        expect(writeText).toHaveBeenCalledWith(PASSWORD);
        expect(showToast.success).not.toHaveBeenCalled();
        expect(showToast.error).not.toHaveBeenCalled();
      });

      it.each([
        ['there is no clipboard (plain HTTP)', undefined],
        ['the write is refused', { writeText: () => Promise.reject(new Error('denied')) }],
      ])('shows a failure and selects the text when %s', async (_name, clipboard) => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
        await openPassword();
        vi.mocked(showToast.success).mockClear();

        copy();

        expect(await screen.findByRole('alert')).toHaveTextContent('Could not copy');
        expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
        expect(showToast.success).not.toHaveBeenCalled();
        expect(showToast.error).not.toHaveBeenCalled();
        const field = screen.getByLabelText<HTMLInputElement>('Temporary password');
        expect(field.selectionEnd).toBe(PASSWORD.length);
      });
    });
  });

  describe('row actions (AC-11, AC-13..AC-16, AC-18)', () => {
    const helper = operator('helper');
    const actions = [
      ['Disable', 'Disable', () => vi.spyOn(apiClient.operators, 'setDisabled')],
      [
        'Revoke all sessions',
        'Revoke all sessions',
        () => vi.spyOn(apiClient.operators, 'revokeSessions'),
      ],
      ['Delete', 'Delete', () => vi.spyOn(apiClient.operators, 'remove')],
    ] as const;

    it.each(actions)(
      '%s asks first; cancel sends nothing, confirm succeeds with one green toast',
      async (item, confirm, spy) => {
        const listing = list(owner, helper);
        const request = spy().mockResolvedValue(undefined as never);
        renderView();

        await choose('helper', item);
        expect(confirmation()).toHaveTextContent('helper');
        press(confirmation(), 'Cancel');
        expect(request).not.toHaveBeenCalled();

        await choose('helper', item);
        press(confirmation(), confirm);

        await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
        expect(request.mock.calls[0]?.[0]).toBe(helper.id);
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
        expect(listing).toHaveBeenCalledTimes(2);
      },
    );

    it('enables at once, without a confirmation', async () => {
      list(owner, operator('helper', { disabled: true }));
      const request = vi
        .spyOn(apiClient.operators, 'setDisabled')
        .mockResolvedValue({ operator: helper });
      renderView();

      await choose('helper', 'Enable');

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
      expect(request).toHaveBeenCalledWith(helper.id, { disabled: false });
    });

    it('resets after a confirmation and shows the new password', async () => {
      list(owner, operator('helper', { disabled: true }));
      vi.spyOn(apiClient.operators, 'resetPassword').mockResolvedValue({
        operator: operator('helper', { disabled: true, mustChangePassword: true }),
        temporaryPassword: PASSWORD,
      });
      renderView();

      await choose('helper', 'Reset password');
      expect(confirmation()).toHaveTextContent('The account stays disabled.');
      press(confirmation(), 'Reset password');

      expect(await screen.findByLabelText('Temporary password')).toHaveValue(PASSWORD);
      expect(showToast.success).toHaveBeenCalledTimes(1);
    });

    it('raises a red toast and closes the confirmation when a reset fails', async () => {
      const listing = list(owner, helper);
      vi.spyOn(apiClient.operators, 'resetPassword').mockRejectedValue(new Error('offline'));
      renderView();

      await choose('helper', 'Reset password');
      press(confirmation(), 'Reset password');

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(screen.queryByLabelText('Temporary password')).not.toBeInTheDocument();
      expect(listing).toHaveBeenCalledTimes(2);
    });

    it('raises a red toast and refreshes the list when the account is gone (AC-3)', async () => {
      const listing = list(owner, helper);
      vi.spyOn(apiClient.operators, 'remove').mockRejectedValue(
        new ApiError('gone', 404, { errorCode: 'OPERATOR_NOT_FOUND' }),
      );
      renderView();

      await choose('helper', 'Delete');
      press(confirmation(), 'Delete');

      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(showToast.success).not.toHaveBeenCalled();
      await waitFor(() => expect(listing).toHaveBeenCalledTimes(2));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  describe('focus after an action (UX-20, NFR-5)', () => {
    const helper = operator('helper');
    const createButton = () => screen.getByRole('button', { name: /create admin/i });
    const gone = () => new ApiError('gone', 404, { errorCode: 'OPERATOR_NOT_FOUND' });

    it('moves to Create admin when a confirmed action finds the account gone', async () => {
      list(owner).mockResolvedValueOnce({ operators: [owner, helper] });
      vi.spyOn(apiClient.operators, 'revokeSessions').mockRejectedValue(gone());
      renderView();

      await choose('helper', 'Revoke all sessions');
      press(confirmation(), 'Revoke all sessions');

      await waitFor(() => expect(createButton()).toHaveFocus());
      expect(screen.queryByText('helper')).not.toBeInTheDocument();
    });

    it('moves to Create admin when Sessions finds the account gone', async () => {
      // The list answers after the dialog has closed, as over a network.
      let answer = () => {};
      list(owner)
        .mockResolvedValueOnce({ operators: [owner, helper] })
        .mockReturnValueOnce(
          new Promise(resolve => {
            answer = () => resolve({ operators: [owner] });
          }),
        );
      vi.spyOn(apiClient.operators, 'listSessions').mockRejectedValue(gone());
      renderView();

      await choose('helper', 'Sessions');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await act(async () => answer());

      await waitFor(() => expect(screen.queryByText('helper')).not.toBeInTheDocument());
      await waitFor(() => expect(createButton()).toHaveFocus());
    });

    it('returns to the row menu button when a failed action leaves the row', async () => {
      list(owner, helper);
      vi.spyOn(apiClient.operators, 'setDisabled').mockRejectedValue(new Error('offline'));
      renderView();

      await choose('helper', 'Disable');
      press(confirmation(), 'Disable');

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Actions for helper' })).toHaveFocus(),
      );
      expect(showToast.error).toHaveBeenCalledTimes(1);
    });
  });

  describe('focus after the user moves on (UX-20)', () => {
    it.each([
      { input: 'presses a key', interact: () => fireEvent.keyDown(document.body, { key: 'Tab' }) },
      { input: 'clicks outside', interact: () => fireEvent.pointerDown(document.body) },
    ])(
      'stays away from the row once the user $input and the list refetches',
      async ({ interact }) => {
        const disabled = operator('helper', { disabled: true });
        list(owner, { ...disabled, displayName: 'Refetched' })
          .mockResolvedValueOnce({ operators: [owner, operator('helper')] })
          .mockResolvedValueOnce({ operators: [owner, disabled] });
        vi.spyOn(apiClient.operators, 'setDisabled').mockResolvedValue({ operator: disabled });
        const { queryClient } = renderView();

        await choose('helper', 'Disable');
        press(confirmation(), 'Disable');
        const menu = () => screen.getByRole('button', { name: 'Actions for helper' });
        await waitFor(() => expect(menu()).toHaveFocus());

        interact();
        act(() => menu().blur());
        await act(() => queryClient.invalidateQueries());

        expect(await screen.findByText('Refetched')).toBeInTheDocument();
        expect(document.body).toHaveFocus();
      },
    );
  });

  describe('sessions dialog (AC-19, AC-20)', () => {
    const helper = operator('helper');
    const sessionList = (...sessions: SessionDto[]) => ({ sessions, totalCount: sessions.length });
    const terminateName = (ip: string) => `Terminate session: Firefox on Linux, ${ip}`;

    it('shows the empty message when there are no sessions', async () => {
      list(owner, helper);
      vi.spyOn(apiClient.operators, 'listSessions').mockResolvedValue(sessionList());
      renderView();

      await choose('helper', 'Sessions');

      expect(await screen.findByText('No active sessions recorded.')).toBeInTheDocument();
    });

    it('shows a notice with Retry and no toast when the sessions fail to load', async () => {
      list(owner, helper);
      vi.spyOn(apiClient.operators, 'listSessions')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(sessionList());
      renderView();
      await choose('helper', 'Sessions');

      expect(await screen.findByText('Could not load sessions')).toBeInTheDocument();
      expect(showToast.error).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByText('No active sessions recorded.')).toBeInTheDocument();
    });

    it('terminates without a confirmation, toasts and moves focus to the next row', async () => {
      list(owner, helper);
      const first = session('s1', '203.0.113.1');
      const second = session('s2', '203.0.113.2');
      vi.spyOn(apiClient.operators, 'listSessions')
        .mockResolvedValueOnce(sessionList(first, second))
        .mockResolvedValue(sessionList(second));
      const revoke = vi.spyOn(apiClient.operators, 'revokeSession').mockResolvedValue(undefined);
      renderView();
      await choose('helper', 'Sessions');

      fireEvent.click(await screen.findByRole('button', { name: terminateName('203.0.113.1') }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: terminateName('203.0.113.2') })).toHaveFocus(),
      );
      expect(revoke).toHaveBeenCalledWith(helper.id, 's1');
      expect(showToast.success).toHaveBeenCalledTimes(1);
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });

    it('raises a red toast and refreshes when the session is already gone', async () => {
      list(owner, helper);
      const sessions = vi
        .spyOn(apiClient.operators, 'listSessions')
        .mockResolvedValueOnce(sessionList(session('s1', '203.0.113.1')))
        .mockResolvedValue(sessionList());
      vi.spyOn(apiClient.operators, 'revokeSession').mockRejectedValue(
        new ApiError('gone', 404, { errorCode: 'AUTH_SESSION_NOT_FOUND' }),
      );
      renderView();
      await choose('helper', 'Sessions');

      fireEvent.click(await screen.findByRole('button', { name: terminateName('203.0.113.1') }));

      expect(await screen.findByText('No active sessions recorded.')).toBeInTheDocument();
      expect(showToast.error).toHaveBeenCalledTimes(1);
      expect(showToast.success).not.toHaveBeenCalled();
      expect(sessions).toHaveBeenCalledTimes(2);
    });

    it('closes with one red toast when the account no longer exists', async () => {
      const listing = list(owner, helper);
      vi.spyOn(apiClient.operators, 'listSessions').mockRejectedValue(
        new ApiError('gone', 404, { errorCode: 'OPERATOR_NOT_FOUND' }),
      );
      renderView();

      await choose('helper', 'Sessions');

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(showToast.error).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(listing).toHaveBeenCalledTimes(2));
    });
  });
});
