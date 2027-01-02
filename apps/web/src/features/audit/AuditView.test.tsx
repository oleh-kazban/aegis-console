import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import {
  AUDIT_ACTIONS,
  type AuditEntryDto,
  type AuditListResponseDto,
  type AuditQueryDto,
} from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

import { AuditView } from './AuditView';

const AT = '2026-12-20T10:30:00.000Z';
const FIRST = '2026-12-20T10:20:00.000Z';
const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const GONE_ID = '22222222-2222-4222-a222-222222222222';
const time = (iso: string) => new Date(iso).toLocaleString(i18n.language);

let nextId = 1;
const entry = (patch: Partial<AuditEntryDto> = {}): AuditEntryDto => ({
  id: nextId++,
  at: AT,
  firstAt: AT,
  action: 'serverStart',
  actorType: 'user',
  actor: 'alice',
  serverId: null,
  serverName: null,
  target: null,
  clientAddress: null,
  attempts: 1,
  details: null,
  ...patch,
});
const page = (entries: AuditEntryDto[], total = entries.length): AuditListResponseDto => ({
  entries,
  total,
  page: 1,
  pageSize: 25,
});

const listSpy = (answer: (query: AuditQueryDto) => AuditListResponseDto) =>
  vi.spyOn(apiClient.audit, 'list').mockImplementation(async query => answer(query ?? {}));

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuditView />
    </QueryClientProvider>,
  );
}

const rows = async () => {
  await screen.findAllByRole('cell');
  // The skeleton rows have cells too.
  await waitFor(() => expect(screen.queryAllByText('Loading')).toHaveLength(0));
  return screen.getAllByRole('row').slice(1);
};
const operatorSelect = () => screen.getByRole('combobox', { name: /operator/i });
const serverSelect = () => screen.getByRole('combobox', { name: /server/i });
const failedSwitch = () => screen.getByRole('switch', { name: 'Show failed sign-ins' });
const choose = async (select: () => HTMLElement, option: string) => {
  await waitFor(() => expect(select()).toBeEnabled());
  fireEvent.click(select());
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const clearButtons = () => screen.queryAllByRole('button', { name: 'Clear filters' });

describe('AuditView', () => {
  beforeEach(() => {
    nextId = 1;
    vi.spyOn(apiClient.audit, 'filters').mockResolvedValue({
      operators: ['alice', 'bob'],
      servers: [
        { id: SERVER_ID, name: 'Chernarus' },
        { id: GONE_ID, name: 'Livonia' },
      ],
    });
    vi.spyOn(apiClient.servers, 'list').mockResolvedValue([
      { id: SERVER_ID, name: 'Chernarus' },
    ] as Awaited<ReturnType<typeof apiClient.servers.list>>);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en-US');
  });

  describe('table (AC-11)', () => {
    it('shows time, operator, action, server and target in that order', async () => {
      listSpy(() => page([entry({ serverName: 'Chernarus', target: 'My Mod' })]));
      renderView();

      const [row] = await rows();

      expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual([
        'Time',
        'Operator',
        'Action',
        'Server',
        'Target',
      ]);
      expect(
        within(row)
          .getAllByRole('cell')
          .map(c => c.textContent),
      ).toEqual([time(AT), 'alice', 'Started server', 'Chernarus', 'My Mod']);
    });

    it('reads an empty server and target as None', async () => {
      listSpy(() => page([entry()]));
      renderView();

      const [row] = await rows();

      expect(within(row).getAllByText('None')).toHaveLength(2);
    });

    it('names Aegis for a scheduled restart (AC-3)', async () => {
      listSpy(() =>
        page([
          entry({ action: 'scheduledRestart', actorType: 'system', actor: null, target: '06:00' }),
        ]),
      );
      renderView();

      const [row] = await rows();

      expect(within(row).getByText('Aegis')).toBeInTheDocument();
      expect(within(row).getByText('Scheduled restart')).toBeInTheDocument();
      expect(within(row).getByText('06:00')).toBeInTheDocument();
    });

    it('shows a failed sign-in with account, reason, address and attempts (AC-6, AC-8)', async () => {
      listSpy(() =>
        page([
          entry({
            action: 'signInFailed',
            actorType: 'none',
            actor: null,
            target: 'alice',
            clientAddress: '203.0.113.1',
            attempts: 3,
            firstAt: FIRST,
            details: { reason: 'too_many_attempts' },
          }),
        ]),
      );
      renderView();

      const [row] = await rows();

      expect(within(row).getByText('Not signed in')).toBeInTheDocument();
      expect(within(row).getByText('Failed sign-in')).toBeInTheDocument();
      expect(within(row).getByText('alice')).toBeInTheDocument();
      expect(within(row).getByText('Reason: Too many attempts')).toBeInTheDocument();
      expect(within(row).getByText('Address: 203.0.113.1')).toBeInTheDocument();
      expect(within(row).getByText(`3 attempts, first ${time(FIRST)}`)).toBeInTheDocument();
    });

    it.each([
      ['wrong_password', 'Wrong username or password'],
      ['unknown_user', 'Wrong username or password'],
      ['disabled', 'Account disabled'],
    ])('says "Unknown account" and translates the reason %s (AC-7)', async (reason, text) => {
      listSpy(() =>
        page([
          entry({
            action: 'signInFailed',
            actorType: 'none',
            actor: null,
            details: { reason },
          }),
        ]),
      );
      renderView();

      const [row] = await rows();

      expect(within(row).getByText('Unknown account')).toBeInTheDocument();
      expect(within(row).getByText(`Reason: ${text}`)).toBeInTheDocument();
      expect(within(row).queryByText(/attempts?, first/)).not.toBeInTheDocument();
    });

    it.each([
      [{ count: 1 }, '1 item'],
      [{ count: 3 }, '3 items'],
      [{ removedCount: 2 }, 'Removed mods: 2'],
      [{ delaySec: 300 }, 'Delay: 5 min'],
      [{ delaySec: 90 }, 'Delay: 90 s'],
      [{ durationMinutes: 60 }, 'Ban length: 60 min'],
      [{ durationMinutes: 0 }, 'Ban length: permanent'],
      [{ reason: 'disabled' }, 'Reason: disabled'],
    ])('shows %j as "%s" under the target (AC-1)', async (details, line) => {
      listSpy(() => page([entry({ action: 'playerBan', details })]));
      renderView();

      const [row] = await rows();

      expect(within(row).getByText(line)).toBeInTheDocument();
    });

    it.each([
      [1, 'Видалено: 1 мод'],
      [2, 'Видалено: 2 моди'],
      [5, 'Видалено: 5 модів'],
    ])('says in Ukrainian that %i mods were removed (NFR-4)', async (removedCount, line) => {
      await i18n.changeLanguage('uk-UA');
      try {
        listSpy(() => page([entry({ action: 'modImport', details: { removedCount } })]));
        renderView();

        expect(await screen.findByText(line)).toBeInTheDocument();
      } finally {
        await i18n.changeLanguage('en-US');
      }
    });

    it.each([
      ['en-US', 'Sent message to players', 'Message: <b>Hi</b> #1', /Reason/],
      ['uk-UA', 'Надіслано повідомлення гравцям', 'Повідомлення: <b>Hi</b> #1', /Причина/],
    ])('shows a sent message in %s, not as a reason', async (language, label, line, reason) => {
      await i18n.changeLanguage(language);
      listSpy(() =>
        page([entry({ action: 'serverBroadcast', details: { message: '<b>Hi</b> #1' } })]),
      );
      renderView();

      const cell = await screen.findByText(line);

      const row = cell.closest('tr') as HTMLElement;
      expect(within(row).getByText(label)).toBeInTheDocument();
      expect(within(row).queryByText(reason)).not.toBeInTheDocument();
    });

    it('shows markup in stored text literally (NFR-3)', async () => {
      listSpy(() => page([entry({ target: '<b>x</b>', details: { reason: '<i>y</i>' } })]));
      const { container } = renderView();

      expect(await screen.findByText('<b>x</b>')).toBeInTheDocument();
      expect(screen.getByText('Reason: <i>y</i>')).toBeInTheDocument();
      expect(container.querySelector('td b, td i')).toBeNull();
    });

    it('shows an unknown action code as it is, and a label for every known one (NFR-4)', async () => {
      listSpy(() => page([entry({ action: 'fromTheFuture' })]));
      renderView();

      expect(await screen.findByText('fromTheFuture')).toBeInTheDocument();
      for (const locale of ['en-US', 'uk-UA']) {
        for (const action of AUDIT_ACTIONS) {
          expect(i18n.exists(`audit.actions.${action}`, { lng: locale, fallbackLng: false })).toBe(
            true,
          );
        }
      }
    });

    it('moves between pages of 25', async () => {
      const list = listSpy(query => page([entry({ target: `page ${query.page}` })], 60));
      renderView();
      await screen.findByText('page 1');

      fireEvent.click(screen.getByRole('button', { name: /next page/i }));

      expect(await screen.findByText('page 2')).toBeInTheDocument();
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    });

    it('offers no create, edit, delete or export control (NFR-1)', async () => {
      listSpy(() => page([entry({ target: 'x' })]));
      renderView();

      const [row] = await rows();

      expect(within(row).queryByRole('button')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /add|create|edit|delete|export/i }),
      ).not.toBeInTheDocument();
    });
  });

  describe('filters (AC-12)', () => {
    it('loads everything by default, with failed sign-ins on and nothing to clear', async () => {
      const list = listSpy(() => page([entry()]));
      renderView();
      await rows();

      expect(list).toHaveBeenLastCalledWith({
        page: 1,
        actor: undefined,
        serverId: undefined,
        failedSignIns: 'true',
      });
      expect(failedSwitch()).toBeChecked();
      expect(clearButtons()).toHaveLength(0);
    });

    it('filters by operator and server together and restarts at page 1', async () => {
      const list = listSpy(query => page([entry({ target: `page ${query.page}` })], 60));
      renderView();
      await screen.findByText('page 1');
      fireEvent.click(screen.getByRole('button', { name: /next page/i }));
      await screen.findByText('page 2');

      await choose(operatorSelect, 'bob');
      await choose(serverSelect, 'Chernarus');

      await waitFor(() =>
        expect(list).toHaveBeenLastCalledWith({
          page: 1,
          actor: 'user:bob',
          serverId: SERVER_ID,
          failedSignIns: 'true',
        }),
      );
    });

    it('offers Aegis as an operator and marks a deleted server (AC-4)', async () => {
      const list = listSpy(() => page([entry()]));
      renderView();
      await rows();

      await choose(serverSelect, 'Livonia (deleted)');
      await choose(operatorSelect, 'Aegis');

      await waitFor(() =>
        expect(list).toHaveBeenLastCalledWith(
          expect.objectContaining({ actor: 'system', serverId: GONE_ID }),
        ),
      );
    });

    it('hides failed sign-ins when switched off, and clearing restores all and focuses Operator', async () => {
      const list = listSpy(() => page([entry()]));
      renderView();
      await rows();

      fireEvent.click(failedSwitch());
      await waitFor(() =>
        expect(list).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 1, failedSignIns: 'false' }),
        ),
      );
      await choose(operatorSelect, 'alice');
      fireEvent.click(clearButtons()[0]);

      expect(failedSwitch()).toBeChecked();
      expect(operatorSelect()).toHaveTextContent('All operators');
      expect(operatorSelect()).toHaveFocus();
      expect(clearButtons()).toHaveLength(0);
    });
  });

  describe('empty and error states (AC-13)', () => {
    it('says there are no records yet, without pagination', async () => {
      listSpy(() => page([]));
      renderView();

      expect(await screen.findByText('No records yet')).toBeInTheDocument();
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
      expect(clearButtons()).toHaveLength(0);
    });

    it('says the filters match nothing, with one way to clear them', async () => {
      listSpy(query => page(query.failedSignIns === 'false' ? [] : [entry()]));
      renderView();
      await rows();

      fireEvent.click(failedSwitch());

      expect(await screen.findByText('No matching records')).toBeInTheDocument();
      expect(screen.queryByText('No records yet')).not.toBeInTheDocument();
      expect(clearButtons()).toHaveLength(1);
    });

    it('shows an error with a retry that loads the list', async () => {
      const list = vi
        .spyOn(apiClient.audit, 'list')
        .mockRejectedValueOnce(new ApiError('boom', 500, 'INTERNAL_ERROR'))
        .mockResolvedValue(page([entry({ target: 'recovered' })]));
      renderView();

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the audit log');
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByText('recovered')).toBeInTheDocument();
      expect(list).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it.each(['succeeds', 'fails again'])(
      'moves focus to the page heading when the retry %s',
      async outcome => {
        const failure = new ApiError('boom', 500, 'INTERNAL_ERROR');
        const list = vi.spyOn(apiClient.audit, 'list').mockRejectedValue(failure);
        renderView();
        const retry = await screen.findByRole('button', { name: 'Try again' });
        if (outcome === 'succeeds') list.mockResolvedValue(page([entry({ target: 'recovered' })]));

        retry.focus();
        fireEvent.click(retry);

        await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
        await screen.findByText(
          outcome === 'succeeds' ? 'recovered' : 'Could not load the audit log',
        );
        await waitFor(() =>
          expect(screen.getByRole('heading', { level: 1, name: 'Audit log' })).toHaveFocus(),
        );
      },
    );

    it('keeps the table and disables the filters when only the options fail', async () => {
      vi.spyOn(apiClient.audit, 'filters').mockRejectedValue(
        new ApiError('boom', 500, 'INTERNAL_ERROR'),
      );
      listSpy(() => page([entry({ target: 'kept' })]));
      renderView();

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the audit log');
      expect(await screen.findByText('kept')).toBeInTheDocument();
      expect(operatorSelect()).toBeDisabled();
      expect(serverSelect()).toBeDisabled();
    });
  });
});

describe('AuditView unattended running records (DSM-00417/00418)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['serverCrash', 'Server crashed', null, null],
    ['serverAutoRestart', 'Restarted server after a crash', null, null],
    ['serverAutoStart', 'Started server with Aegis', null, null],
    [
      'serverAutoRestartGaveUp',
      'Gave up restarting server',
      'gave_up',
      'the restart limit was reached',
    ],
    [
      'serverAutoStartFailed',
      'Automatic start did not happen',
      'port_in_use',
      'the query port already answers',
    ],
    [
      'serverAutoStartFailed',
      'Automatic start did not happen',
      'start_failed',
      'the server did not start',
    ],
    ['serverAutoStartFailed', 'Automatic start did not happen', 'new_code', 'new_code'],
  ] as const)('shows %s as "%s" with its reason', async (action, label, reason, text) => {
    vi.spyOn(apiClient.audit, 'filters').mockResolvedValue({ operators: [], servers: [] });
    listSpy(() =>
      page([
        entry({
          action,
          actorType: 'system',
          actor: null,
          details: reason ? { reason } : null,
        }),
      ]),
    );
    renderView();

    const [row] = await rows();

    expect(within(row).getByText(label)).toBeInTheDocument();
    expect(within(row).getByText('Aegis')).toBeInTheDocument();
    if (text) expect(within(row).getByText(`Reason: ${text}`)).toBeInTheDocument();
  });
});
