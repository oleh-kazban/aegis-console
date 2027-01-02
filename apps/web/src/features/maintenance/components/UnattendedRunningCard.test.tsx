import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerDetailDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { renderWithQueryClient, SERVER_ID, serverDetail } from '../__fixtures__/servers';

import { UnattendedRunningCard } from './UnattendedRunningCard';

const crashSwitch = () => screen.getByRole('switch', { name: /^Restart after a crash/ });
const bootSwitch = () => screen.getByRole('switch', { name: /^Start when Aegis starts/ });

async function renderCard() {
  renderWithQueryClient(<UnattendedRunningCard serverId={SERVER_ID} />);
  await screen.findByRole('switch', { name: /^Restart after a crash/ });
}

describe('UnattendedRunningCard (DSM-00417/00418)', () => {
  let saved: ServerDetailDto;

  beforeEach(() => {
    saved = serverDetail({ status: 'running' });
    vi.spyOn(showToast, 'success').mockReturnValue('ok');
    vi.spyOn(showToast, 'error').mockReturnValue('err');
    vi.spyOn(apiClient.servers, 'get').mockImplementation(async () => saved);
    vi.spyOn(apiClient.servers, 'update').mockImplementation(async (_id, dto) => {
      saved = { ...saved, ...dto } as ServerDetailDto;
      return saved;
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows both switches off and enabled, with what they do', async () => {
    await renderCard();

    expect(screen.getByText('Unattended running')).toBeInTheDocument();
    expect(crashSwitch()).not.toBeChecked();
    expect(bootSwitch()).not.toBeChecked();
    expect(crashSwitch()).toBeEnabled();
    expect(crashSwitch()).toHaveAccessibleDescription(/up to 3 times in 10 minutes/);
    expect(bootSwitch()).toHaveAccessibleDescription(/even if an operator had stopped it/);
  });

  it.each([
    ['autoRestart', crashSwitch],
    ['startWithAegis', bootSwitch],
  ])('saves only %s at once and shows a success toast', async (field, control) => {
    await renderCard();

    fireEvent.click(control());

    await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
    expect(apiClient.servers.update).toHaveBeenCalledExactlyOnceWith(SERVER_ID, { [field]: true });
    expect(control()).toBeChecked();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('shows a red toast and returns to the saved value when saving fails', async () => {
    vi.mocked(apiClient.servers.update).mockRejectedValue(new Error('Network down'));
    await renderCard();

    fireEvent.click(crashSwitch());

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(crashSwitch()).not.toBeChecked());
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('keeps focus and ignores a second change while one is being saved', async () => {
    vi.mocked(apiClient.servers.update).mockReturnValue(new Promise(() => undefined));
    await renderCard();
    crashSwitch().focus();

    fireEvent.click(crashSwitch());
    await waitFor(() => expect(apiClient.servers.update).toHaveBeenCalled());
    fireEvent.click(crashSwitch());

    expect(apiClient.servers.update).toHaveBeenCalledTimes(1);
    expect(crashSwitch()).toBeChecked();
    expect(crashSwitch()).toHaveFocus();
  });

  it('offers a retry when the settings cannot be loaded', async () => {
    vi.mocked(apiClient.servers.get).mockRejectedValueOnce(new Error('down'));
    renderWithQueryClient(<UnattendedRunningCard serverId={SERVER_ID} />);

    expect(await screen.findByText('These settings could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByRole('switch', { name: /^Restart after a crash/ })).toBeEnabled();
  });
});
