import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EmptyServersState } from './EmptyServersState';

describe('EmptyServersState', () => {
  it('renders zero-state iconography, copy, and action button', () => {
    const handleAdd = vi.fn();
    render(<EmptyServersState onAddServer={handleAdd} />);

    expect(screen.getByTestId('zero-state-banner')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'No DayZ Servers Registered' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your DayZ Server Manager control plane is initialized with zero servers/i),
    ).toBeInTheDocument();

    const button = screen.getByRole('button', { name: /Add DayZ Server/i });
    expect(button).toBeInTheDocument();
    fireEvent.click(button);
    expect(handleAdd).toHaveBeenCalledTimes(1);
  });

  it('does not add an h1 or h3 of its own', () => {
    render(<EmptyServersState onAddServer={vi.fn()} />);

    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });
});
