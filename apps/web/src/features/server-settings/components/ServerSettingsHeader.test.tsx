import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EMPTY_LAUNCH_OPTIONS, type ServerDetailDto } from '@aegis/api-contracts';

import { ServerSettingsHeader } from './ServerSettingsHeader';

const detail: ServerDetailDto = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'DayZ Namalsk',
  description: null,
  status: 'stopped',
  gamePort: 2402,
  queryPort: 27018,
  rconPort: 2410,
  isDefault: false,
  lastExit: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  installPath: 'C:\\DayZServer',
  profilePath: 'profiles',
  missionPath: 'mpmissions\\a',
  launchOptions: EMPTY_LAUNCH_OPTIONS,
  runtime: null,
  pendingStop: null,
  restartRequested: false,
  hostTimeZone: 'UTC',
  autoRestart: false,
  startWithAegis: false,
  maxPlayers: 60,
  rconIp: '127.0.0.1',
  publicAddress: null,
  playerMessageLanguage: 'en-US',
  playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
  rconPassword: null,
};

function setup(props: Partial<{ hasChanges: boolean; isSaving: boolean }> = {}) {
  const onAddServer = vi.fn();
  render(
    <ServerSettingsHeader
      detail={detail}
      hasChanges={props.hasChanges ?? true}
      isSaving={props.isSaving ?? false}
      onAddServer={onAddServer}
    />,
  );
  return { onAddServer };
}

describe('ServerSettingsHeader', () => {
  it('shows the title and the server name in the description', () => {
    setup();
    expect(screen.getByRole('heading', { level: 1, name: 'Server Settings' })).toBeTruthy();
    expect(screen.getByText('DayZ Namalsk')).toBeTruthy();
    expect(screen.getByText(/Manage ports, execution flags, BattlEye RCON/)).toBeTruthy();
  });

  it('calls onAddServer when Add new server is clicked', () => {
    const { onAddServer } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Add new server/ }));
    expect(onAddServer).toHaveBeenCalledTimes(1);
  });

  it('renders a submit button bound to the settings form', () => {
    setup();
    const save = screen.getByRole('button', { name: /Save changes/ });
    expect(save.getAttribute('type')).toBe('submit');
    expect(save.getAttribute('form')).toBe('server-settings-form');
    expect(save.getAttribute('aria-disabled')).toBeNull();
  });

  it('marks Save inert when there are no changes', () => {
    setup({ hasChanges: false });
    expect(screen.getByRole('button', { name: /Save changes/ }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });

  it('disables Save while saving', () => {
    setup({ isSaving: true });
    expect(screen.getByRole('button', { name: /Save changes/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
