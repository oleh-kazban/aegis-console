import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import { serverQueryKeys } from '@aegis/web/core';
import { i18n } from '@aegis/web/core/i18n';

import { UnsavedChangesScope } from '../../core/forms/UnsavedChangesProvider';
import { SERVER_ID } from '../maintenance/__fixtures__/servers';

import { fill, mockApi, newClient, press } from './__fixtures__/harness';
import { STEAM64, UID } from './__fixtures__/players';
import { AddWhitelistModal } from './AddWhitelistModal';

let api: ReturnType<typeof mockApi>['api'];
let toast: ReturnType<typeof mockApi>['toast'];
let onClose: () => void;
let invalidate: ReturnType<typeof vi.spyOn>;

function show(player?: { label: string; nickname: string }) {
  const client = newClient();
  invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <UnsavedChangesScope>
        <AddWhitelistModal serverId={SERVER_ID} player={player} onClose={onClose} />
      </UnsavedChangesScope>
    </QueryClientProvider>,
  );
  return screen.getByRole('dialog', { name: 'Add to whitelist' });
}

const ID = 'Steam64 or Bohemia UID';
const NOTE = 'Note (optional // comment)';
const BULK = 'One entry per line (ID // optional note)';
const submit = (dialog: HTMLElement) => press(dialog, 'Add to whitelist');
const closed = () => waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
const toBulk = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('tab', { name: 'Bulk paste' }));
const entry = (id: string) => ({ id, idType: 'steam64' as const, comment: '' });
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => String(76561198000000000n + BigInt(i))).join('\n');

beforeEach(() => {
  ({ api, toast } = mockApi());
  onClose = vi.fn<() => void>();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage('en-US');
});

describe('single entry (AC-14, AC-16)', () => {
  it('writes a trimmed ID with its note, then toasts, refreshes and closes', async () => {
    const dialog = show();
    fill(dialog, ID, `  ${UID} `);
    fill(dialog, NOTE, 'Squad');

    submit(dialog);
    await closed();

    expect(api.addWhitelist).toHaveBeenCalledWith(SERVER_ID, {
      entries: [{ id: UID, comment: 'Squad' }],
    });
    expect(toast.success).toHaveBeenCalledWith(
      expect.any(String),
      'Player added to whitelist.txt.',
      undefined,
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: serverQueryKeys.players(SERVER_ID) });
  });

  it.each([
    {
      what: 'a bad ID',
      id: '123',
      note: '',
      label: ID,
      message: 'Enter a 17-digit Steam64 ID or a 44-character Bohemia UID.',
    },
    {
      what: 'a note over 120',
      id: STEAM64,
      note: 'x'.repeat(121),
      label: NOTE,
      message: 'The note must be one line of 120',
    },
  ])('marks $what inline, focuses it and sends nothing', async ({ id, note, label, message }) => {
    const dialog = show();
    fill(dialog, ID, id);
    fill(dialog, NOTE, note);

    submit(dialog);

    await waitFor(() => expect(within(dialog).getByLabelText(label)).toHaveFocus());
    expect(dialog).toHaveTextContent(message);
    expect(api.addWhitelist).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['a duplicate ID', 409, { errorCode: 'WHITELIST_ENTRY_EXISTS' }],
    [
      'an error on no visible field',
      400,
      {
        errorCode: 'VALIDATION_FAILED',
        fieldErrors: { 'entries.0.id': { code: 'INVALID_FORMAT', message: 'x' } },
      },
    ],
    ['a refused file', 400, { errorCode: 'CONFIG_PATH_INVALID' }],
  ])('keeps the dialog and its input with a red toast on %s', async (_label, status, data) => {
    api.addWhitelist.mockRejectedValue(new ApiError('boom', status, data));
    const dialog = show();
    fill(dialog, ID, STEAM64);

    submit(dialog);

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByLabelText(ID)).toHaveValue(STEAM64);
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows a server error of a visible field inline, without a toast', async () => {
    api.addWhitelist.mockRejectedValue(
      new ApiError('invalid', 400, {
        errorCode: 'VALIDATION_FAILED',
        fieldErrors: { comment: { code: 'REQUIRED', message: 'x' } },
      }),
    );
    const dialog = show();
    fill(dialog, ID, STEAM64);

    submit(dialog);

    await waitFor(() =>
      expect(within(dialog).getByLabelText(NOTE)).toHaveAttribute('aria-invalid', 'true'),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('prefills the note of a row without an ID, cut to 120 characters', () => {
    const dialog = show({ label: 'Alpha', nickname: 'y'.repeat(150) });

    expect(within(dialog).getByLabelText(NOTE)).toHaveValue('y'.repeat(120));
    expect(within(dialog).queryByRole('tab')).not.toBeInTheDocument();
  });

  it('cannot be sent twice while pending', async () => {
    api.addWhitelist.mockImplementation(() => new Promise(() => undefined));
    const dialog = show();
    fill(dialog, ID, STEAM64);

    submit(dialog);
    await waitFor(() => expect(within(dialog).getByLabelText(ID)).toBeDisabled());
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    toBulk(dialog);

    expect(api.addWhitelist).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByLabelText(BULK)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('closes without a prompt after only the mode changed, and asks once text is typed', async () => {
    const dialog = show();
    expect(within(dialog).getByRole('tablist', { name: 'Entry mode' })).toBeInTheDocument();
    toBulk(dialog);
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Single entry' }));
    expect(within(dialog).getByLabelText(ID)).toBeInTheDocument();
    toBulk(dialog);
    press(dialog, 'Cancel');
    expect(onClose).toHaveBeenCalledTimes(1);

    fill(dialog, BULK, STEAM64);
    press(dialog, 'Cancel');

    expect(await screen.findByText(i18n.t('shell.forms.discard.title'))).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('bulk paste (AC-14, AC-16)', () => {
  const paste = (text: string) => {
    const dialog = show();
    toBulk(dialog);
    fill(dialog, BULK, text);
    submit(dialog);
    return dialog;
  };

  it('sends each line with its note and reports added and skipped counts', async () => {
    api.addWhitelist.mockResolvedValue({ added: [entry(STEAM64)], skipped: [UID] });

    paste(`// header\n${STEAM64} // Alice\n\n${UID}`);
    await closed();

    expect(api.addWhitelist).toHaveBeenCalledWith(SERVER_ID, {
      entries: [
        { id: STEAM64, comment: 'Alice' },
        { id: UID, comment: '' },
      ],
    });
    expect(toast.success).toHaveBeenCalledWith(
      expect.any(String),
      'Entries added to whitelist.txt: 1. Already listed: 1.',
      undefined,
    );
  });

  it('says so with an info toast when every line was already listed', async () => {
    api.addWhitelist.mockResolvedValue({ added: [], skipped: [STEAM64] });

    paste(STEAM64);
    await closed();

    expect(toast.info).toHaveBeenCalledWith(
      'All pasted entries are already on the whitelist.',
      undefined,
      undefined,
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('accepts exactly 200 lines, comment lines not counted', async () => {
    paste(`// team\n${lines(200)}\n`);
    await closed();

    expect(api.addWhitelist.mock.calls[0]?.[1].entries).toHaveLength(200);
  });

  it.each([
    ['nothing but comments', '// only', 'Enter at least one valid Steam64'],
    ['an unreadable line', `${STEAM64}\nnot-an-id`, 'Unrecognized player ID on line: not-an-id'],
    ['201 lines', lines(201), 'Paste no more than 200 lines.'],
    ['a note over 120', `${STEAM64} // ${'z'.repeat(121)}`, 'The note must be one line of 120'],
  ])('marks %s inline on the paste box', async (_label, text, message) => {
    const dialog = paste(text);

    const area = within(dialog).getByLabelText(BULK);
    await waitFor(() => expect(area).toHaveFocus());
    expect(area).toHaveAttribute('aria-invalid', 'true');
    expect(area).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(api.addWhitelist).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('words the errors in Ukrainian', async () => {
    await i18n.changeLanguage('uk-UA');
    const client = newClient();
    render(
      <QueryClientProvider client={client}>
        <AddWhitelistModal serverId={SERVER_ID} onClose={onClose} />
      </QueryClientProvider>,
    );
    const dialog = screen.getByRole('dialog');

    press(dialog, 'Додати в білий список');

    expect(await within(dialog).findByText(/Введіть 17-значний Steam64/)).toBeInTheDocument();
  });
});
