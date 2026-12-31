import type { ReactNode } from 'react';

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { RestartScheduleDto } from '@aegis/api-contracts';

import {
  addButton,
  apiError,
  DEFAULT_TIMES,
  deferred,
  dialogButton,
  fakeRestartApi,
  removeButton,
  row,
  slot,
  spyOnToasts,
  times,
  toggle,
} from '../__fixtures__/restart-schedules';
import { renderWithQueryClient, SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { ScheduledRestartsCard } from './ScheduledRestartsCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const saveButton = () => screen.getByRole('button', { name: 'Add' });
const trigger = () => screen.getByRole('button', { name: /^Daily time/ });

async function renderCard() {
  renderWithQueryClient(<ScheduledRestartsCard serverId={SERVER_ID} />);
  await waitFor(() => expect(times()).toEqual(DEFAULT_TIMES));
}

const pickHour = (hour: string) => {
  if (!screen.queryByRole('listbox', { name: 'Hours' })) {
    fireEvent.click(trigger());
  }
  fireEvent.click(
    within(screen.getByRole('listbox', { name: 'Hours' })).getByRole('option', { name: hour }),
  );
};

const openAndPick = (hour: string) => {
  fireEvent.click(addButton());
  pickHour(hour);
};

const duplicateError = () =>
  new ApiError('A restart at 06:00 is already scheduled for "Namalsk".', 409, {
    statusCode: 409,
    error: 'Conflict',
    errorCode: 'RESTART_SCHEDULE_TIME_CONFLICT',
    message: 'A restart at 06:00 is already scheduled for "Namalsk".',
    params: { name: 'Namalsk', timeOfDay: '06:00' },
    fieldErrors: {
      timeOfDay: {
        code: 'RESTART_SCHEDULE_TIME_CONFLICT',
        message: 'A restart at 06:00 is already scheduled for "Namalsk".',
        params: { timeOfDay: '06:00' },
      },
    },
  });

describe('ScheduledRestartsCard changes (AC-2)', () => {
  let api: ReturnType<typeof fakeRestartApi>;
  let toasts: ReturnType<typeof spyOnToasts>;

  beforeEach(() => {
    api = fakeRestartApi();
    toasts = spyOnToasts();
    vi.spyOn(apiClient.servers, 'get').mockResolvedValue(serverDetail());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('adding a time', () => {
    it('saves it, toasts, closes the form, lists it and keeps it after a reload', async () => {
      await renderCard();
      openAndPick('09');

      fireEvent.click(saveButton());

      await waitFor(() => expect(times()).toContain('09:00'));
      expect(api.create).toHaveBeenCalledWith(SERVER_ID, { timeOfDay: '09:00' });
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Add' })).toBeNull());
      expect(toasts.success).toHaveBeenCalledWith(
        'Restart Time Added',
        'The server restarts every day at 09:00.',
        undefined,
      );
      expect(toasts.error).not.toHaveBeenCalled();
      expect(addButton()).toHaveFocus();

      cleanup();
      renderWithQueryClient(<ScheduledRestartsCard serverId={SERVER_ID} />);
      await waitFor(() => expect(times()).toContain('09:00'));
    });

    it('refuses an empty time inline without a request or a toast', async () => {
      await renderCard();
      fireEvent.click(addButton());

      fireEvent.click(saveButton());

      expect(screen.getByText('Select a time.')).toBeInTheDocument();
      expect(api.create).not.toHaveBeenCalled();
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('cancels without a request, focuses "Add time" and opens empty again', async () => {
      await renderCard();
      openAndPick('09');
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      cancel.focus();

      fireEvent.click(cancel);

      expect(addButton()).toHaveFocus();
      fireEvent.click(addButton());

      expect(trigger()).toHaveTextContent('Select time');
      expect(api.create).not.toHaveBeenCalled();
    });

    it('sends one request when saved twice, and stays busy while saving', async () => {
      const pending = deferred<RestartScheduleDto>();
      api.create.mockReturnValue(pending.promise);
      await renderCard();
      openAndPick('09');
      const button = saveButton();
      const form = button.closest('form') as HTMLFormElement;

      act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
      });
      fireEvent.submit(form);

      await waitFor(() => expect(api.create).toHaveBeenCalled());
      expect(api.create).toHaveBeenCalledTimes(1);
      const submit = form.querySelector('button[type="submit"]');
      await waitFor(() => expect(submit).toHaveAttribute('aria-disabled', 'true'));
    });

    it('shows a duplicate time at the field without a toast until the value changes', async () => {
      api.create.mockRejectedValueOnce(duplicateError());
      await renderCard();
      openAndPick('06');

      fireEvent.click(saveButton());

      expect(
        await screen.findByText('A restart at 06:00 is already scheduled.'),
      ).toBeInTheDocument();
      expect(trigger()).toHaveAttribute('aria-invalid', 'true');
      await waitFor(() => expect(trigger()).toHaveFocus());
      expect(toasts.error).not.toHaveBeenCalled();
      expect(toasts.success).not.toHaveBeenCalled();

      pickHour('07');
      expect(screen.queryByText(/already scheduled/)).not.toBeInTheDocument();
    });

    it.each([
      ['a server error', apiError(500, 'INTERNAL_SERVER_ERROR')],
      ['a failure that is not from the API', new Error('boom')],
    ])('raises a red toast and keeps the form on %s', async (_case, error) => {
      api.create.mockRejectedValueOnce(error);
      await renderCard();
      openAndPick('09');

      fireEvent.click(saveButton());

      await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(1));
      expect(toasts.success).not.toHaveBeenCalled();
      expect(trigger()).toHaveTextContent('09:00');

      // The next attempt is not blocked.
      await waitFor(() => expect(saveButton()).not.toHaveAttribute('aria-disabled', 'true'));
      fireEvent.click(saveButton());
      await waitFor(() => expect(times()).toContain('09:00'));
    });

    it('raises a red toast for a duplicate whose form was closed meanwhile', async () => {
      const pending = deferred<RestartScheduleDto>();
      api.create.mockReturnValue(pending.promise);
      await renderCard();
      openAndPick('06');
      fireEvent.click(saveButton());
      await waitFor(() => expect(api.create).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await act(async () => pending.reject(duplicateError()));

      await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(1));
    });

    it('still toasts a success whose form was closed, without closing a new form', async () => {
      const pending = deferred<RestartScheduleDto>();
      api.create.mockReturnValue(pending.promise);
      await renderCard();
      openAndPick('09');
      fireEvent.click(saveButton());
      await waitFor(() => expect(api.create).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(addButton());
      await act(async () => pending.resolve(slot('09:00', true)));

      await waitFor(() => expect(toasts.success).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
      expect(saveButton()).toBeInTheDocument();
    });
  });

  describe('switching a time', () => {
    it.each([
      [false, 'Restart Time Switched On', 'The daily restart at 12:00 is on.'],
      [true, 'Restart Time Switched Off', 'The daily restart at 12:00 is off.'],
    ])('saves a time that was enabled=%s, toasts and reloads', async (was, title, text) => {
      await renderCard();
      if (was) {
        fireEvent.click(toggle('12:00'));
        await waitFor(() => expect(toasts.success).toHaveBeenCalled());
        await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
        toasts.success.mockClear();
      }

      fireEvent.click(toggle('12:00'));

      await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(title, text, undefined));
      expect(api.update).toHaveBeenLastCalledWith(SERVER_ID, slot('12:00').id, {
        enabled: !was,
      });
      await waitFor(() => expect(toggle('12:00')).toHaveProperty('checked', !was));
      expect(within(row('12:00')).queryAllByText('Paused')).toHaveLength(was ? 1 : 0);
    });

    it('keeps the new state after a reload', async () => {
      await renderCard();
      fireEvent.click(toggle('12:00'));
      await waitFor(() => expect(toasts.success).toHaveBeenCalled());

      cleanup();
      renderWithQueryClient(<ScheduledRestartsCard serverId={SERVER_ID} />);

      await waitFor(() => expect(toggle('12:00')).toBeChecked());
      expect(toggle('06:00')).not.toBeChecked();
    });

    it('sends one request while saving, showing the requested state and keeping focus', async () => {
      api.update.mockReturnValue(new Promise(() => undefined));
      await renderCard();
      toggle('12:00').focus();

      fireEvent.click(toggle('12:00'));
      await waitFor(() => expect(api.update).toHaveBeenCalled());
      fireEvent.click(toggle('12:00'));

      expect(api.update).toHaveBeenCalledTimes(1);
      expect(toggle('12:00')).toBeChecked();
      expect(toggle('12:00')).toHaveFocus();
    });

    it('raises a red toast, returns the switch and allows another try on failure', async () => {
      api.update.mockRejectedValueOnce(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await renderCard();

      fireEvent.click(toggle('12:00'));

      await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(toggle('12:00')).not.toBeChecked());
      expect(toasts.success).not.toHaveBeenCalled();
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));

      fireEvent.click(toggle('12:00'));
      await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    });
  });

  describe('deleting a time', () => {
    const confirm = () => fireEvent.click(dialogButton('Remove'));

    it('asks first, naming the time, and keeps it on cancel', async () => {
      await renderCard();

      fireEvent.click(removeButton('12:00'));
      const dialog = screen.getByRole('alertdialog');
      expect(within(dialog).getByText('Remove the 12:00 restart?')).toBeInTheDocument();
      expect(
        within(dialog).getByText('The server will no longer restart at 12:00 each day.'),
      ).toBeInTheDocument();

      fireEvent.click(dialogButton('Cancel'));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(api.delete).not.toHaveBeenCalled();
      expect(times()).toEqual(DEFAULT_TIMES);
    });

    it('deletes after confirmation, toasts, focuses "Add time" and stays deleted', async () => {
      await renderCard();
      fireEvent.click(removeButton('12:00'));

      confirm();

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(api.delete).toHaveBeenCalledWith(SERVER_ID, slot('12:00').id);
      expect(times()).toEqual(['00:00', '06:00', '18:00']);
      expect(toasts.success).toHaveBeenCalledWith(
        'Restart Time Removed',
        'The daily restart at 12:00 has been removed.',
        undefined,
      );
      await waitFor(() => expect(addButton()).toHaveFocus());

      cleanup();
      renderWithQueryClient(<ScheduledRestartsCard serverId={SERVER_ID} />);
      await waitFor(() => expect(times()).toEqual(['00:00', '06:00', '18:00']));
    });

    it('sends one request when confirmed twice and cannot be cancelled meanwhile', async () => {
      api.delete.mockReturnValue(new Promise(() => undefined));
      await renderCard();
      fireEvent.click(removeButton('12:00'));
      const button = dialogButton('Remove');

      act(() => {
        fireEvent.click(button);
        fireEvent.click(button);
      });

      await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'));
      expect(api.delete).toHaveBeenCalledTimes(1);
      expect(dialogButton('Cancel')).toBeDisabled();
    });

    it('focuses "Add time" when the time was already deleted elsewhere', async () => {
      const remove = api.delete.getMockImplementation() as typeof apiClient.restartSchedules.delete;
      api.delete.mockImplementationOnce(async (serverId, id) => {
        await remove(serverId, id);
        throw apiError(404, 'RESTART_SCHEDULE_NOT_FOUND');
      });
      await renderCard();
      removeButton('12:00').focus();
      fireEvent.click(removeButton('12:00'));

      confirm();

      await waitFor(() => expect(addButton()).toHaveFocus());
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(times()).toEqual(['00:00', '06:00', '18:00']);
      expect(toasts.error).toHaveBeenCalledTimes(1);
    });

    it("returns focus to the row's delete button after any other failure", async () => {
      api.delete.mockRejectedValueOnce(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await renderCard();
      removeButton('12:00').focus();
      fireEvent.click(removeButton('12:00'));

      confirm();

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      await waitFor(() => expect(removeButton('12:00')).toHaveFocus());
    });

    it('raises a red toast, closes the dialog and reloads the list on failure', async () => {
      api.delete.mockRejectedValueOnce(apiError(404, 'RESTART_SCHEDULE_NOT_FOUND'));
      await renderCard();
      fireEvent.click(removeButton('12:00'));

      confirm();

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(toasts.error).toHaveBeenCalledTimes(1);
      expect(toasts.error).toHaveBeenCalledWith(
        'Restart Schedule Not Found',
        'The selected restart schedule no longer exists.',
        undefined,
      );
      expect(toasts.success).not.toHaveBeenCalled();
      expect(api.list).toHaveBeenCalledTimes(2);

      // The next delete is not blocked.
      fireEvent.click(removeButton('12:00'));
      confirm();
      await waitFor(() => expect(api.delete).toHaveBeenCalledTimes(2));
    });
  });
});
