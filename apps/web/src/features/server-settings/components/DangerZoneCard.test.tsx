import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DangerZoneCard } from './DangerZoneCard';

function setup(props: { isServerLocked: boolean; isDeleteDisabled: boolean }) {
  const onDelete = vi.fn();
  render(<DangerZoneCard {...props} onDelete={onDelete} />);
  return { onDelete };
}

describe('DangerZoneCard', () => {
  it('shows the danger zone copy', () => {
    setup({ isServerLocked: false, isDeleteDisabled: false });
    expect(screen.getByRole('heading', { name: 'Danger Zone' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Delete Server Instance' })).toBeTruthy();
    expect(screen.getByText(/Game files and missions on disk remain intact/)).toBeTruthy();
  });

  it('calls onDelete when Delete server is clicked', () => {
    const { onDelete } = setup({ isServerLocked: false, isDeleteDisabled: false });
    fireEvent.click(screen.getByRole('button', { name: /Delete server/ }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('hides the stop hint when the server is not locked', () => {
    setup({ isServerLocked: false, isDeleteDisabled: false });
    expect(screen.queryByText('Server must be stopped before deletion.')).toBeNull();
  });

  it('shows the stop hint and disables delete when the server is locked', () => {
    const { onDelete } = setup({ isServerLocked: true, isDeleteDisabled: true });
    expect(screen.getByText('Server must be stopped before deletion.')).toBeTruthy();
    const button = screen.getByRole('button', { name: /Delete server/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('disables delete when isDeleteDisabled is set without a lock', () => {
    setup({ isServerLocked: false, isDeleteDisabled: true });
    expect(
      (screen.getByRole('button', { name: /Delete server/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByText('Server must be stopped before deletion.')).toBeNull();
  });
});
