import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ModsHeader } from './ModsHeader';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

type Props = Parameters<typeof ModsHeader>[0];

function renderHeader(overrides: Partial<Props> = {}) {
  const props: Props = {
    serverName: 'DayZ Chernarus',
    serverStatus: 'stopped',
    isServerLocked: false,
    isCheckingUpdates: false,
    hasWorkshopMods: true,
    onCheckUpdates: vi.fn(),
    onOpenImportModal: vi.fn(),
    onOpenExportModal: vi.fn(),
    onOpenAddModal: vi.fn(),
    ...overrides,
  };
  render(<ModsHeader {...props} />);
  return props;
}

describe('ModsHeader', () => {
  it('shows the title and the server name', () => {
    renderHeader();

    expect(screen.getByRole('heading', { level: 1, name: 'Mods Management' })).toBeInTheDocument();
    expect(screen.getByText('DayZ Chernarus')).toBeInTheDocument();
  });

  it('calls each handler from its button', () => {
    const props = renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import Preset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export Preset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Mod' }));

    expect(props.onCheckUpdates).toHaveBeenCalledTimes(1);
    expect(props.onOpenImportModal).toHaveBeenCalledTimes(1);
    expect(props.onOpenExportModal).toHaveBeenCalledTimes(1);
    expect(props.onOpenAddModal).toHaveBeenCalledTimes(1);
  });

  it('disables import and add while the server is locked but keeps update check available', () => {
    renderHeader({ isServerLocked: true });

    expect(screen.getByRole('button', { name: 'Import Preset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add Mod' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check for updates' })).toBeEnabled();
  });

  it('disables export with an explanatory title when there are no workshop mods', () => {
    renderHeader({ hasWorkshopMods: false });

    const exportButton = screen.getByRole('button', { name: 'Export Preset' });
    expect(exportButton).toBeDisabled();
    expect(exportButton).toHaveAttribute('title', 'No Workshop mods configured to export');
  });

  it('enables export without a title when workshop mods exist', () => {
    renderHeader({ hasWorkshopMods: true });

    const exportButton = screen.getByRole('button', { name: 'Export Preset' });
    expect(exportButton).toBeEnabled();
    expect(exportButton).not.toHaveAttribute('title');
  });
});

describe('ModsHeader while SteamCMD is not ready', () => {
  const REASON = 'SteamCMD is not ready';
  const NAMES = ['Download / Update All', 'Verify Mods'];
  const unready = (overrides: Partial<Props> = {}) => {
    const handlers = { onDownloadBatch: vi.fn(), onVerifyAll: vi.fn() };
    renderHeader({
      isSteamCmdUnavailable: true,
      isWorkshopReady: false,
      steamDisabledReason: REASON,
      ...handlers,
      ...overrides,
    });
    return handlers;
  };

  it.each(NAMES)('keeps "%s" focusable, aria-disabled and explained by a tooltip', name => {
    unready();
    const action = screen.getByRole('button', { name });

    act(() => action.focus());

    expect(action).toHaveFocus();
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('tooltip')).toHaveTextContent(REASON);
  });

  it('runs no handler on click or keyboard', async () => {
    const user = userEvent.setup();
    const handlers = unready();

    for (const name of NAMES) {
      const action = screen.getByRole('button', { name });
      await user.click(action);
      act(() => action.focus());
      await user.keyboard('{Enter}');
      await user.keyboard(' ');
    }

    expect(handlers.onDownloadBatch).not.toHaveBeenCalled();
    expect(handlers.onVerifyAll).not.toHaveBeenCalled();
  });

  it('links to Steam settings', () => {
    unready();

    expect(screen.getByRole('link', { name: 'Open Steam Settings' })).toHaveAttribute(
      'href',
      '/settings/steam',
    );
  });

  it('shows no link when there are no SteamCMD actions', () => {
    unready({ onDownloadBatch: undefined, onVerifyAll: undefined });

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps a server lock as a plain disabled button without a link', () => {
    renderHeader({ isServerLocked: true, onDownloadBatch: vi.fn() });

    const action = screen.getByRole('button', { name: 'Download / Update All' });
    expect(action).toBeDisabled();
    expect(action).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
