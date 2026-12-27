import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SessionList } from './SessionList';

const session = {
  id: 's1',
  deviceSummary: 'Firefox on Linux',
  ipAddress: '203.0.113.7',
  lastActiveAt: new Date(Date.now() - 120_000).toISOString(),
  createdAt: new Date().toISOString(),
  expiresAt: new Date().toISOString(),
  isCurrent: false,
};

describe('SessionList (AC-19)', () => {
  it('shows device, address and time since activity, and no current mark', () => {
    render(<SessionList sessions={[session]} onTerminate={vi.fn()} />);

    expect(screen.getByRole('listitem')).toHaveTextContent('Firefox on Linux');
    expect(screen.getByRole('listitem')).toHaveTextContent('203.0.113.7');
    expect(screen.getByRole('listitem')).toHaveTextContent('Active 2 minutes ago');
    expect(screen.queryByText('Current Session')).not.toBeInTheDocument();
  });

  it('marks the button of a pending termination busy', () => {
    render(<SessionList sessions={[session]} onTerminate={vi.fn()} pendingId="s1" />);
    const button = screen.getByRole('button', {
      name: 'Terminate session: Firefox on Linux, 203.0.113.7',
    });

    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('passes the session to the handler', () => {
    const onTerminate = vi.fn();
    render(<SessionList sessions={[session]} onTerminate={onTerminate} />);

    fireEvent.click(screen.getByRole('button'));

    expect(onTerminate).toHaveBeenCalledWith(session);
  });
});
