import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PasswordStrengthBar } from './PasswordStrengthBar';

describe('PasswordStrengthBar', () => {
  it('renders default empty state when password is empty or omitted', () => {
    const { rerender } = render(<PasswordStrengthBar password="" />);

    expect(screen.getByText('Password Strength')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();

    // Verify all 6 checklist items are displayed
    expect(screen.getByText('At least 8')).toBeInTheDocument();
    expect(screen.getByText('1+ number')).toBeInTheDocument();
    expect(screen.getByText('1+ symbol')).toBeInTheDocument();
    expect(screen.getByText('Uppercase')).toBeInTheDocument();
    expect(screen.getByText('Lowercase')).toBeInTheDocument();
    expect(screen.getByText('No spaces')).toBeInTheDocument();

    // When omitted completely (testing default props)
    rerender(
      <PasswordStrengthBar password={undefined as unknown as string} className="custom-class" />,
    );
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });

  it('tells a screen reader whether each rule is met (UX-22)', () => {
    render(<PasswordStrengthBar password="abc" />);

    expect(screen.getByText('Lowercase').parentElement).toHaveTextContent('Lowercase, met');
    expect(screen.getByText('Uppercase').parentElement).toHaveTextContent('Uppercase, not met');
  });

  it('evaluates weak score when 1 or 2 criteria are met', () => {
    // Only lowercase + length (2 criteria)
    render(<PasswordStrengthBar password="short" />);
    expect(screen.getByText('Weak')).toBeInTheDocument();
  });

  it('evaluates fair score when 3 or 4 criteria are met', () => {
    // length (>=8), lowercase, uppercase, no whitespace (4 criteria)
    render(<PasswordStrengthBar password="LongerPassword" />);
    expect(screen.getByText('Fair')).toBeInTheDocument();
  });

  it('evaluates good score when exactly 5 criteria are met', () => {
    // length, lower, upper, number, no whitespace (missing symbol -> 5 criteria)
    render(<PasswordStrengthBar password="GoodPassword1" />);
    expect(screen.getByText('Good')).toBeInTheDocument();
  });

  it('evaluates strong score when all 6 criteria are met', () => {
    // length, number, symbol, upper, lower, no whitespace (6 criteria)
    render(<PasswordStrengthBar password="Str0ng!Pass1" />);
    expect(screen.getByText('Strong')).toBeInTheDocument();
  });

  it('applies whitespace penalty and marks no-whitespace criterion invalid', () => {
    // Has length, lower, upper, number, symbol, but contains space
    render(<PasswordStrengthBar password="Str0ng !Pass1" />);

    // Should not be strong due to space
    expect(screen.queryByText('Strong')).not.toBeInTheDocument();
    expect(screen.getByText('Good')).toBeInTheDocument();
  });

  it('penalizes passwords exceeding 64 characters', () => {
    const excessivePassword = 'Str0ng!Pass1' + 'a'.repeat(60); // 72 chars
    render(<PasswordStrengthBar password={excessivePassword} />);

    // 8-64 characters is false
    expect(screen.queryByText('Strong')).not.toBeInTheDocument();
  });

  // jsdom has no layout: the container-sized grid is pinned by its classes.
  it('sizes the caption grid by the checker width and lets captions wrap', () => {
    render(<PasswordStrengthBar password="" />);
    const caption = screen.getByText('Lowercase').parentElement;
    const grid = caption?.parentElement;

    expect(grid?.parentElement).toHaveClass('@container');
    expect(grid?.children).toHaveLength(6);
    expect(grid).toHaveClass('grid', 'grid-cols-1', '@3xs:grid-cols-2', '@2xs:grid-cols-3');
    expect(caption).not.toHaveClass('whitespace-nowrap');
  });

  it.each([
    { password: '', filled: 0 },
    { password: 'short', filled: 2 },
    { password: 'Str0ng!Pass1', filled: 6 },
  ])(
    'fills one of six segments per rule met: "$password" fills $filled',
    ({ password, filled }) => {
      render(<PasswordStrengthBar password={password} />);
      const bar = screen.getByText('Password Strength').parentElement?.nextElementSibling;
      const segments = Array.from(bar?.children ?? []);
      const empty = 'bg-[var(--color-border-subtle)]';

      expect(segments).toHaveLength(6);
      expect(segments.filter(segment => !segment.classList.contains(empty))).toHaveLength(filled);
    },
  );
});
