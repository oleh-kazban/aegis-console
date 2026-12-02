import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { OptionRow } from './OptionRow';

// Contract assumed: props `selected`, `highlighted`, `disabled`, `onSelect`, `leading`,
// `trailing`, `children`, plus native attributes (id, className). `highlighted` renders
// data-highlighted="true"; the attribute is absent otherwise.

describe('OptionRow', () => {
  it('renders an element with role option and its children', () => {
    render(<OptionRow>Alpha</OptionRow>);
    expect(screen.getByRole('option', { name: 'Alpha' })).toBeInTheDocument();
  });

  it('sets aria-selected from selected', () => {
    const { rerender } = render(<OptionRow selected>Alpha</OptionRow>);
    expect(screen.getByRole('option')).toHaveAttribute('aria-selected', 'true');
    rerender(<OptionRow selected={false}>Alpha</OptionRow>);
    expect(screen.getByRole('option')).toHaveAttribute('aria-selected', 'false');
  });

  it('marks the highlighted row with data-highlighted', () => {
    const { rerender } = render(<OptionRow highlighted>Alpha</OptionRow>);
    expect(screen.getByRole('option')).toHaveAttribute('data-highlighted', 'true');
    rerender(<OptionRow>Alpha</OptionRow>);
    expect(screen.getByRole('option')).not.toHaveAttribute('data-highlighted');
  });

  it('uses the surface-subtle token for the highlight', () => {
    render(<OptionRow highlighted>Alpha</OptionRow>);
    expect(screen.getByRole('option').className).toContain('--color-surface-subtle');
  });

  it('calls onSelect when clicked', async () => {
    const onSelect = vi.fn();
    render(<OptionRow onSelect={onSelect}>Alpha</OptionRow>);
    await userEvent.setup().click(screen.getByRole('option'));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('exposes aria-disabled and does not call onSelect when disabled', async () => {
    const onSelect = vi.fn();
    render(
      <OptionRow disabled onSelect={onSelect}>
        Alpha
      </OptionRow>,
    );
    const row = screen.getByRole('option');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    await userEvent.setup().click(row);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does not set aria-disabled when enabled', () => {
    render(<OptionRow>Alpha</OptionRow>);
    expect(screen.getByRole('option')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('renders leading content first and trailing content last', () => {
    render(
      <OptionRow leading={<span data-testid="lead" />} trailing={<span data-testid="trail" />}>
        Alpha
      </OptionRow>,
    );
    const row = screen.getByRole('option');
    expect(row.textContent).toContain('Alpha');
    expect(row.firstElementChild).toBe(screen.getByTestId('lead'));
    expect(row.lastElementChild).toBe(screen.getByTestId('trail'));
  });

  it('forwards id and className', () => {
    render(
      <OptionRow id="opt-1" className="extra">
        Alpha
      </OptionRow>,
    );
    const row = screen.getByRole('option');
    expect(row).toHaveAttribute('id', 'opt-1');
    expect(row).toHaveClass('extra');
  });

  it("calls a caller's onClick as well as onSelect", async () => {
    const onClick = vi.fn();
    const onSelect = vi.fn();
    render(
      <OptionRow onClick={onClick} onSelect={onSelect}>
        Alpha
      </OptionRow>,
    );
    await userEvent.setup().click(screen.getByRole('option'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
