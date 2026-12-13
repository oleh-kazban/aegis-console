import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { ServerDetailDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { serverQueryKeys } from '@aegis/web/core';

import { renderWithQueryClient, SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { PlayerWarningsCard } from './PlayerWarningsCard';

const detail = serverDetail({ status: 'running', playerWarningMinutes: [30, 10] });

const warningsField = () =>
  screen.getByRole('combobox', { name: 'Player warning times (minutes)' });
const saveButton = () => screen.getByRole('button', { name: /Save changes/i });
const tags = () =>
  screen
    .queryAllByRole('button', { name: /^Remove \d+$/ })
    .map(button => button.getAttribute('aria-label'));

const addWarning = (text: string) => {
  fireEvent.focus(warningsField());
  fireEvent.change(warningsField(), { target: { value: text } });
  fireEvent.keyDown(warningsField(), { key: 'Enter' });
};

async function renderCard() {
  const client = renderWithQueryClient(<PlayerWarningsCard serverId={SERVER_ID} />);
  await waitFor(() => expect(tags()).toEqual(['Remove 30', 'Remove 10']));
  return client;
}

const removeWarning = (minutes: number) =>
  fireEvent.click(screen.getByRole('button', { name: `Remove ${minutes}` }));
const expectInert = () => expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
const expectActive = () => expect(saveButton()).not.toHaveAttribute('aria-disabled');

function deferred() {
  let resolve!: (value: ServerDetailDto) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ServerDetailDto>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A 400 that names the given fields. */
const fieldError = (fieldErrors: Record<string, string>) =>
  new ApiError('Validation failed', 400, {
    statusCode: 400,
    error: 'Bad Request',
    errorCode: 'VALIDATION_FAILED',
    message: 'Validation failed',
    fieldErrors: Object.fromEntries(
      Object.entries(fieldErrors).map(([field, message]) => [
        field,
        { code: 'INVALID_VALUE', message },
      ]),
    ),
  });

/** Another client changes the server, and the detail is read again. */
async function refetchAs(
  client: Awaited<ReturnType<typeof renderCard>>,
  changes: Partial<ServerDetailDto>,
) {
  vi.mocked(apiClient.servers.get).mockResolvedValue({ ...detail, ...changes });
  await act(() => client.refetchQueries({ queryKey: serverQueryKeys.detail(SERVER_ID) }));
}

describe('PlayerWarningsCard (DSM-00367)', () => {
  beforeEach(() => {
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
    vi.spyOn(apiClient.servers, 'get').mockResolvedValue(detail);
    vi.spyOn(apiClient.servers, 'update').mockImplementation(async (_id, dto) => ({
      ...detail,
      playerWarningMinutes: dto.playerWarningMinutes ?? detail.playerWarningMinutes,
    }));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('has no server locale field', async () => {
    await renderCard();

    expect(screen.queryByRole('combobox', { name: 'Server locale' })).not.toBeInTheDocument();
  });

  it('is editable on a running server and says the 1-minute warning is always sent', async () => {
    await renderCard();

    expect(warningsField()).toBeEnabled();
    expect(warningsField()).not.toHaveAttribute('readonly');
    expect(warningsField()).toHaveAccessibleDescription('The 1-minute warning is always sent.');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('sorts an added time largest first, saves the list and shows a success toast', async () => {
    await renderCard();

    addWarning('20');

    expect(tags()).toEqual(['Remove 30', 'Remove 20', 'Remove 10']);
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(apiClient.servers.update).toHaveBeenCalledWith(SERVER_ID, {
        playerWarningMinutes: [30, 20, 10],
      }),
    );
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
  });

  it('adds the typed time when the field loses focus', async () => {
    await renderCard();

    fireEvent.focus(warningsField());
    fireEvent.change(warningsField(), { target: { value: '45' } });
    fireEvent.blur(warningsField());

    expect(tags()).toEqual(['Remove 45', 'Remove 30', 'Remove 10']);
  });

  it('saves an empty list after every time is removed', async () => {
    await renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Remove 30' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove 10' }));
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(apiClient.servers.update).toHaveBeenCalledWith(SERVER_ID, {
        playerWarningMinutes: [],
      }),
    );
  });

  it.each([
    ['abc', 'Enter a whole number of minutes.'],
    ['1', 'Enter a number from 2 to 60.'],
    ['61', 'Enter a number from 2 to 60.'],
    ['10', 'Tag already added'],
    ['010', 'Tag already added'],
  ])('refuses %j with an inline message and no change', async (text, message) => {
    await renderCard();

    addWarning(text);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(warningsField()).toHaveAttribute('aria-invalid', 'true');
    expect(tags()).toEqual(['Remove 30', 'Remove 10']);
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows an API field error inline, without an error toast, until the list changes', async () => {
    const message = 'Warning times must be different whole numbers from 2 to 60';
    vi.mocked(apiClient.servers.update).mockRejectedValueOnce(
      new ApiError('Validation failed', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'VALIDATION_FAILED',
        message,
        fieldErrors: { playerWarningMinutes: { code: 'INVALID_VALUE', message } },
      }),
    );
    await renderCard();
    addWarning('20');

    fireEvent.click(saveButton());

    await waitFor(() => expect(warningsField()).toHaveAttribute('aria-invalid', 'true'));
    expect(warningsField().getAttribute('aria-describedby')).toContain('error');
    await waitFor(() => expect(warningsField()).toHaveFocus());
    expect(showToast.error).not.toHaveBeenCalled();

    addWarning('15');

    expect(warningsField()).toHaveAttribute('aria-invalid', 'false');
  });

  it('shows no fields until the server detail has loaded', () => {
    vi.mocked(apiClient.servers.get).mockReturnValue(new Promise(() => undefined));

    renderWithQueryClient(<PlayerWarningsCard serverId={SERVER_ID} />);

    expect(screen.getByText('Stop and restart notifications')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save changes/i })).not.toBeInTheDocument();
  });

  it('follows a refetched server detail while nothing was edited, with Save inert', async () => {
    const client = await renderCard();

    await refetchAs(client, { playerWarningMinutes: [45] });

    await waitFor(() => expect(tags()).toEqual(['Remove 45']));
    expectInert();
  });

  it('keeps edited times when the server detail is refetched', async () => {
    const client = await renderCard();
    addWarning('20');

    await refetchAs(client, { playerWarningMinutes: [45] });

    expect(tags()).toEqual(['Remove 30', 'Remove 20', 'Remove 10']);
    expectActive();
  });

  it('turns Save inert again when the times are set back to the saved ones', async () => {
    await renderCard();
    addWarning('20');
    expectActive();

    removeWarning(20);

    expectInert();
  });

  it('shows the saved values with Save inert after a successful save', async () => {
    vi.mocked(apiClient.servers.update).mockImplementation(async (_id, dto) => {
      const saved = { ...detail, ...dto } as ServerDetailDto;
      vi.mocked(apiClient.servers.get).mockResolvedValue(saved);
      return saved;
    });
    await renderCard();
    addWarning('20');

    fireEvent.click(saveButton());

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(tags()).toEqual(['Remove 30', 'Remove 20', 'Remove 10']));
    expectInert();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('does not let a refetch started before the save bring the old times back', async () => {
    const stale = deferred();
    const saved = { ...detail, playerWarningMinutes: [30, 20, 10] };
    const client = await renderCard();
    vi.mocked(apiClient.servers.get).mockReturnValueOnce(stale.promise).mockResolvedValue(saved);
    act(() => void client.refetchQueries({ queryKey: serverQueryKeys.detail(SERVER_ID) }));
    addWarning('20');

    fireEvent.click(saveButton());
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    await act(async () => stale.resolve(detail));

    expect(tags()).toEqual(['Remove 30', 'Remove 20', 'Remove 10']);
  });

  it('sends one request when the form is submitted twice', async () => {
    vi.mocked(apiClient.servers.update).mockReturnValue(deferred().promise);
    await renderCard();
    addWarning('20');
    const form = saveButton().closest('form') as HTMLFormElement;

    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(apiClient.servers.update).toHaveBeenCalled());
    expect(apiClient.servers.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'times',
      () => addWarning('20'),
      () => addWarning('15'),
      () => expect(tags()).toEqual(['Remove 30', 'Remove 20', 'Remove 15', 'Remove 10']),
    ],
    [
      'times, set back to the old value',
      () => addWarning('20'),
      () => removeWarning(20),
      () => expect(tags()).toEqual(['Remove 30', 'Remove 10']),
    ],
  ])(
    'keeps an edit of %s made while a save is in flight',
    async (_case, editBefore, editDuring, expectKept) => {
      const request = deferred();
      vi.mocked(apiClient.servers.update).mockReturnValue(request.promise);
      await renderCard();
      editBefore();
      fireEvent.click(saveButton());
      await waitFor(() => expect(apiClient.servers.update).toHaveBeenCalled());
      const sent = vi.mocked(apiClient.servers.update).mock.calls[0][1];
      const saved = { ...detail, ...sent } as ServerDetailDto;
      vi.mocked(apiClient.servers.get).mockResolvedValue(saved);

      editDuring();
      await act(async () => request.resolve(saved));
      await waitFor(() => expect(showToast.success).toHaveBeenCalled());

      expectKept();
      expectActive();
    },
  );

  it('raises the red toast and keeps the edit when a save fails without field errors', async () => {
    vi.mocked(apiClient.servers.update).mockRejectedValue(new Error('Network down'));
    await renderCard();
    addWarning('20');

    fireEvent.click(saveButton());

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    expect(showToast.success).not.toHaveBeenCalled();
    expect(tags()).toEqual(['Remove 30', 'Remove 20', 'Remove 10']);
    expectActive();
  });

  it('raises the red toast when the save fails after the card is gone', async () => {
    const request = deferred();
    vi.mocked(apiClient.servers.update).mockReturnValue(request.promise);
    await renderCard();
    addWarning('20');
    fireEvent.click(saveButton());
    await waitFor(() => expect(apiClient.servers.update).toHaveBeenCalled());

    cleanup();
    await act(async () => request.reject(fieldError({ playerWarningMinutes: 'Bad times' })));

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
  });
});
