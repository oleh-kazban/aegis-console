import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { ModsStatusBanners } from './ModsStatusBanners';

type Props = Parameters<typeof ModsStatusBanners>[0];

function renderBanners(overrides: Partial<Props> = {}) {
  const props: Props = {
    serverStatus: 'stopped',
    isServerLocked: false,
    updateAvailableCount: 0,
    isFiltered: false,
    isCustomSorted: false,
    onResetSort: vi.fn(),
    ...overrides,
  };
  render(<ModsStatusBanners {...props} />);
  return props;
}

const PAUSED_FILTER =
  'Load order drag-and-drop and move controls are disabled while search or status filters are active.';
const PAUSED_SORT =
  'Load order drag-and-drop and move controls are disabled while custom sorting is active.';
const PAUSED_BOTH =
  'Load order drag-and-drop and move controls are disabled while search, status filters, or custom sorting are active.';

describe('ModsStatusBanners', () => {
  it('renders nothing when the server is free and nothing is filtered or sorted', () => {
    const { container } = render(
      <ModsStatusBanners
        serverStatus="stopped"
        isServerLocked={false}
        updateAvailableCount={0}
        isFiltered={false}
        isCustomSorted={false}
        onResetSort={vi.fn()}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the locked notice with the server status when the server is locked', () => {
    renderBanners({ serverStatus: 'running', isServerLocked: true });

    expect(screen.getByText('Server is Active — Mod Configuration Locked')).toBeInTheDocument();
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.queryByText('running')).not.toBeInTheDocument();
  });

  it('shows the server status label in the active language', async () => {
    await act(async () => {
      await switchToUkrainianTestBundle({ serverStatus: { running: 'uk-running' } });
    });
    try {
      renderBanners({ serverStatus: 'running', isServerLocked: true });

      expect(screen.getByText('uk-running')).toBeInTheDocument();
    } finally {
      await act(async () => {
        await restoreEnglish();
      });
    }
  });

  it('shows the update notice with the count only when updates are available', () => {
    renderBanners({ updateAvailableCount: 3 });

    expect(screen.getByText('Workshop Updates Available')).toBeInTheDocument();
    expect(screen.getByText(/3 updates available on Steam Workshop/)).toBeInTheDocument();
  });

  it('explains the paused reorder for filters', () => {
    renderBanners({ isFiltered: true });

    expect(screen.getByText(PAUSED_FILTER)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset to Load Order' })).not.toBeInTheDocument();
  });

  it('explains the paused reorder for custom sorting and offers the reset', () => {
    const props = renderBanners({ isCustomSorted: true });

    expect(screen.getByText(PAUSED_SORT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset to Load Order' }));
    expect(props.onResetSort).toHaveBeenCalledTimes(1);
  });

  it('explains the paused reorder for filters and custom sorting together', () => {
    renderBanners({ isFiltered: true, isCustomSorted: true });

    expect(screen.getByText(PAUSED_BOTH)).toBeInTheDocument();
  });

  it('hides the paused text when the server is locked but still offers the sort reset', () => {
    renderBanners({ isServerLocked: true, isFiltered: true, isCustomSorted: true });

    expect(screen.queryByText(PAUSED_BOTH)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset to Load Order' })).toBeInTheDocument();
  });
});
