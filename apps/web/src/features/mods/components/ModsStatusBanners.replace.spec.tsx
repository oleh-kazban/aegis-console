import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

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
    onReplaceRealFolders: vi.fn(),
    ...overrides,
  };
  const view = render(<ModsStatusBanners {...props} />);
  return { props, ...view };
}

const REPLACE = 'Back up and replace...';

describe('ModsStatusBanners real folder notice', () => {
  it.each([undefined, 0])('is hidden when the real folder count is %s', count => {
    const { container } = renderBanners({ realFolderCount: count });

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the singular count and an enabled replace button for one real folder', () => {
    renderBanners({ realFolderCount: 1 });

    expect(screen.getByText('Real folders block Workshop links')).toBeInTheDocument();
    expect(
      screen.getByText('1 mod has a real folder in the server directory instead of a link.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: REPLACE })).toBeEnabled();
  });

  it('shows the plural count', () => {
    renderBanners({ realFolderCount: 25 });

    expect(
      screen.getByText('25 mods have real folders in the server directory instead of links.'),
    ).toBeInTheDocument();
  });

  it('calls onReplaceRealFolders when the button is pressed', () => {
    const { props } = renderBanners({ realFolderCount: 2 });

    fireEvent.click(screen.getByRole('button', { name: REPLACE }));

    expect(props.onReplaceRealFolders).toHaveBeenCalledTimes(1);
  });

  it('disables the button and explains why when replace is disabled', () => {
    const { props } = renderBanners({
      realFolderCount: 2,
      isReplaceDisabled: true,
      replaceDisabledReason: 'Stop the server to replace folders.',
    });

    const button = screen.getByRole('button', { name: REPLACE });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Stop the server to replace folders.');
    fireEvent.click(button);
    expect(props.onReplaceRealFolders).not.toHaveBeenCalled();
  });
});
