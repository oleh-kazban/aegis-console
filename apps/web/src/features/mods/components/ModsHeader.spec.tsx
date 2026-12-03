import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ModsHeader } from './ModsHeader';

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
