import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { i18n } from '@aegis/web/core/i18n';
import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { StopServerDialog, type StopServerDialogProps } from './StopServerDialog';

const onSubmit = vi.fn();
const onClose = vi.fn();

function renderDialog(props: Partial<StopServerDialogProps> = {}) {
  return render(
    <StopServerDialog
      serverName="Namalsk"
      isPending={false}
      fieldErrors={{}}
      onSubmit={onSubmit}
      onClose={onClose}
      {...props}
    />,
  );
}

const preset = (label: string) => screen.getByRole('radio', { name: label });
const messageField = () => screen.getByLabelText('In-game warning (optional)');
const submit = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const WARNING_INVALID = 'Remove tabs and other control or text-direction characters.';

describe('StopServerDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en-US');
  });

  it('defaults to stopping now, without a warning field', () => {
    renderDialog();

    expect(screen.getByRole('dialog')).toHaveAccessibleName('Stop "Namalsk"');
    expect(preset('Now')).toBeChecked();
    expect(screen.getAllByRole('radio').map(radio => radio.closest('label')?.textContent)).toEqual([
      'Now',
      '1 min',
      '5 min',
      '10 min',
      '15 min',
      '30 min',
    ]);
    expect(
      screen.getByText('The server stops right away and players are disconnected.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('In-game warning (optional)')).not.toBeInTheDocument();

    submit('Stop now');
    expect(onSubmit).toHaveBeenCalledWith({ delaySec: 0 });
  });

  it('schedules a delayed stop and shows the default warning players will see', () => {
    renderDialog();
    fireEvent.click(preset('5 min'));

    expect(
      screen.getByText(
        'Players are warned now and the server stops in 5 minutes. You can cancel until then.',
      ),
    ).toBeInTheDocument();
    expect(messageField()).toHaveAttribute(
      'placeholder',
      'The server is going to be stopped in 5 minutes. Please stop and get out of your vehicle.',
    );
    expect(messageField()).toHaveAttribute('maxLength', '120');

    submit('Schedule stop');
    expect(onSubmit).toHaveBeenCalledWith({ delaySec: 300 });
  });

  it.each([
    [
      'stop',
      '5 min',
      'Сервер буде зупинено через 5 хвилин. Зупиніться та вийдіть із транспортного засобу.',
    ],
    ['stop', '1 min', 'Сервер зупиняється. Негайно вийдіть із гри.'],
    ['restart', '1 min', 'Сервер перезапускається. Негайно вийдіть із гри.'],
  ] as const)(
    'shows the %s placeholder in the player message language, not the UI one (%s)',
    (kind, delay, text) => {
      renderDialog({ kind, language: 'uk-UA' });
      fireEvent.click(preset(delay));

      expect(screen.getByLabelText('In-game warning (optional)')).toHaveAttribute(
        'placeholder',
        text,
      );
    },
  );

  it('sends a custom warning, but not a blank one', () => {
    renderDialog();
    fireEvent.click(preset('1 min'));
    fireEvent.change(messageField(), { target: { value: 'Wipe in one minute!' } });
    submit('Schedule stop');
    expect(onSubmit).toHaveBeenLastCalledWith({ delaySec: 60, message: 'Wipe in one minute!' });

    fireEvent.change(messageField(), { target: { value: '   ' } });
    submit('Schedule stop');
    expect(onSubmit).toHaveBeenLastCalledWith({ delaySec: 60 });
  });

  it('validates the warning before sending and clears the error on edit', () => {
    renderDialog();
    fireEvent.click(preset('10 min'));
    fireEvent.change(messageField(), { target: { value: 'Bye\u0007' } });
    submit('Schedule stop');

    expect(onSubmit).not.toHaveBeenCalled();
    expect(messageField()).toHaveAccessibleDescription(WARNING_INVALID);
    expect(messageField()).toHaveFocus();

    fireEvent.change(messageField(), { target: { value: 'Bye' } });
    expect(messageField()).not.toHaveAccessibleDescription();
  });

  it.each(['stop', 'restart'] as const)(
    'refuses a text-direction character in the %s warning, in Ukrainian',
    async kind => {
      await act(async () => {
        await i18n.changeLanguage('uk-UA');
      });
      renderDialog({ kind });
      fireEvent.click(screen.getByRole('radio', { name: '5 хв' }));
      const field = screen.getByRole('textbox');
      fireEvent.change(field, { target: { value: 'a\u202eb' } });

      fireEvent.submit(field.closest('form') as HTMLFormElement);

      expect(onSubmit).not.toHaveBeenCalled();
      expect(field).toHaveAccessibleDescription(
        'Приберіть табуляцію, інші керівні символи й символи напрямку тексту.',
      );
    },
  );

  it('clears a client error when another preset is chosen', () => {
    renderDialog();
    fireEvent.click(preset('10 min'));
    fireEvent.change(messageField(), { target: { value: 'Bye\u0007' } });
    submit('Schedule stop');
    fireEvent.click(preset('15 min'));
    expect(messageField()).not.toHaveAccessibleDescription();
  });

  it('shows server field errors inline', () => {
    renderDialog({
      fieldErrors: { message: 'Too long for BattlEye.', delaySec: 'Delay is out of range.' },
    });
    fireEvent.click(preset('5 min'));
    expect(messageField()).toHaveAccessibleDescription(WARNING_INVALID);
    expect(screen.queryByText('Too long for BattlEye.')).not.toBeInTheDocument();
    expect(screen.getByText('Delay is out of range.')).toHaveAttribute('role', 'alert');
  });

  it('closes from Cancel and the close button', () => {
    renderDialog();
    submit('Cancel');
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('locks the form while the request is in flight', () => {
    renderDialog({ isPending: true });
    expect(preset('Now')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.submit(
      screen.getByRole('button', { name: /Stop now/ }).closest('form') as HTMLElement,
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  // R-STR-2: the delay in the summary is a plural-aware dictionary text, not the text of the
  // in-game warning. Assumed keys: maintenance.delay.minutes_{one,few,many,other}
  // ({{count}}). The presets are whole minutes, so seconds and hours never show here.
  describe('delay in the current language', () => {
    const UK_DELAY = {
      maintenance: {
        stop: { delayedSummary: 'UK зупинка через {{delay}}' },
        dialog: { delayMinutes: '{{minutes}} хв' },
        delay: {
          minutes_one: '{{count}} хвилину',
          minutes_few: '{{count}} хвилини',
          minutes_many: '{{count}} хвилин',
          minutes_other: '{{count}} хвилини',
        },
      },
    };

    afterEach(async () => {
      cleanup();
      await act(async () => {
        await restoreEnglish();
      });
    });

    it.each([
      ['1 хв', 'UK зупинка через 1 хвилину'],
      ['5 хв', 'UK зупинка через 5 хвилин'],
      ['30 хв', 'UK зупинка через 30 хвилин'],
    ])('shows the %s delay from the dictionary in the summary', async (label, summary) => {
      await act(async () => {
        await switchToUkrainianTestBundle(UK_DELAY);
      });
      renderDialog();

      fireEvent.click(preset(label));

      expect(screen.getByText(summary)).toBeInTheDocument();
    });
  });
});
