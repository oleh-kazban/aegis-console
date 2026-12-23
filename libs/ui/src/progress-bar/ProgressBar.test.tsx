import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import keyframesCss from '../styles/keyframes.css?raw';

import { ProgressBar } from './ProgressBar';

describe('ProgressBar', () => {
  it('renders with role="progressbar" and default ARIA bounds', () => {
    render(<ProgressBar aria-label="Progress" value={40} />);

    const progressbar = screen.getByRole('progressbar');
    expect(progressbar).toBeInTheDocument();
    expect(progressbar).toHaveAttribute('aria-valuenow', '40');
    expect(progressbar).toHaveAttribute('aria-valuemin', '0');
    expect(progressbar).toHaveAttribute('aria-valuemax', '100');
    expect(progressbar).toHaveAttribute('aria-valuetext', '40%');

    const fillIndicator = progressbar.firstElementChild as HTMLElement;
    expect(fillIndicator).toHaveStyle({ width: '40%' });
  });

  it('clamps values exceeding max or below min', () => {
    const { rerender } = render(<ProgressBar aria-label="Progress" value={150} max={100} />);
    let progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuenow', '100');
    expect(progressbar.firstElementChild).toHaveStyle({ width: '100%' });

    rerender(<ProgressBar aria-label="Progress" value={-20} min={0} />);
    progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuenow', '0');
    expect(progressbar.firstElementChild).toHaveStyle({ width: '0%' });
  });

  it('supports custom min and max scaling', () => {
    render(<ProgressBar aria-label="Progress" value={150} min={100} max={200} showValue />);

    const progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuenow', '150');
    expect(progressbar).toHaveAttribute('aria-valuemin', '100');
    expect(progressbar).toHaveAttribute('aria-valuemax', '200');
    expect(progressbar.firstElementChild).toHaveStyle({ width: '50%' });
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('renders indeterminate state without numeric ARIA values', () => {
    render(<ProgressBar indeterminate label="Syncing..." />);

    const progressbar = screen.getByRole('progressbar');
    expect(progressbar).not.toHaveAttribute('aria-valuenow');
    expect(progressbar).not.toHaveAttribute('aria-valuemin');
    expect(progressbar).not.toHaveAttribute('aria-valuemax');

    const fillIndicator = progressbar.firstElementChild as HTMLElement;
    expect(fillIndicator).toHaveClass('animate-progress-indeterminate');
  });

  it('connects label via aria-labelledby', () => {
    render(<ProgressBar label="Task Progress" value={60} />);

    const label = screen.getByText('Task Progress');
    const progressbar = screen.getByRole('progressbar');

    expect(progressbar).toHaveAttribute('aria-labelledby', label.id);
  });

  it('renders custom valueLabel overriding default percentage', () => {
    render(<ProgressBar aria-label="Progress" value={3} max={10} valueLabel="3 of 10 completed" />);

    expect(screen.getByText('3 of 10 completed')).toBeInTheDocument();
    expect(screen.queryByText('30%')).not.toBeInTheDocument();
  });

  it('renders helperText when provided', () => {
    render(
      <ProgressBar
        aria-label="Progress"
        value={25}
        helperText="Probing remote nodes for block verification"
      />,
    );

    expect(screen.getByText('Probing remote nodes for block verification')).toBeInTheDocument();
  });

  it('applies dimensional sizes correctly to the track', () => {
    const { rerender } = render(<ProgressBar aria-label="Progress" size="sm" value={30} />);
    let progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveClass('h-1');

    rerender(<ProgressBar aria-label="Progress" size="md" value={30} />);
    progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveClass('h-2');

    rerender(<ProgressBar aria-label="Progress" size="lg" value={30} />);
    progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveClass('h-3');
  });

  it('safely handles min >= 100 without producing NaN or zero division', () => {
    render(<ProgressBar aria-label="Progress" value={100} min={100} showValue />);

    const progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuemin', '100');
    expect(progressbar).toHaveAttribute('aria-valuemax', '101');
    expect(progressbar).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('0%')).toBeInTheDocument();
  });

  it('applies variant color classes to the active bar indicator', () => {
    const { rerender } = render(<ProgressBar aria-label="Progress" variant="warning" value={50} />);
    let fill = screen.getByRole('progressbar').firstElementChild;
    expect(fill).toHaveClass('bg-[var(--color-status-warning)]');

    rerender(<ProgressBar aria-label="Progress" variant="danger" value={50} />);
    fill = screen.getByRole('progressbar').firstElementChild;
    expect(fill).toHaveClass('bg-[var(--color-status-danger)]');

    rerender(<ProgressBar aria-label="Progress" variant="success" value={50} />);
    fill = screen.getByRole('progressbar').firstElementChild;
    expect(fill).toHaveClass('bg-[var(--color-status-success)]');
  });

  it('forwards ref to root container', () => {
    const ref = createRef<HTMLDivElement>();
    render(<ProgressBar aria-label="Progress" ref={ref} value={50} />);

    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(ref.current?.querySelector('[role="progressbar"]')).toBeInTheDocument();
  });

  describe('active state (AC-27)', () => {
    const shimmerOf = (bar: HTMLElement) => bar.querySelector('.animate-progress-shimmer');

    it('keeps value, fill width, aria-valuenow and value text and marks the bar busy', () => {
      render(<ProgressBar aria-label="Progress" value={42} active showValue />);

      const progressbar = screen.getByRole('progressbar');
      expect(progressbar).toHaveAttribute('aria-valuenow', '42');
      expect(progressbar).toHaveAttribute('aria-valuetext', '42%');
      expect(progressbar).toHaveAttribute('aria-busy', 'true');
      expect(progressbar.firstElementChild).toHaveStyle({ width: '42%' });
    });

    it('adds an aria-hidden shimmer clipped to the fill', () => {
      render(<ProgressBar aria-label="Progress" value={42} active />);

      const progressbar = screen.getByRole('progressbar');
      const wrapper = shimmerOf(progressbar)?.parentElement;
      expect(wrapper).toHaveAttribute('aria-hidden', 'true');
      expect(wrapper).toHaveStyle({ width: '42%' });
    });

    it('spans the full track while the value is 0', () => {
      render(<ProgressBar aria-label="Progress" value={0} active />);

      const progressbar = screen.getByRole('progressbar');
      expect(progressbar).toHaveAttribute('aria-valuenow', '0');
      expect(shimmerOf(progressbar)?.parentElement).toHaveStyle({ width: '100%' });
    });

    it('has no shimmer and no aria-busy when not active', () => {
      render(<ProgressBar aria-label="Progress" value={42} />);

      const progressbar = screen.getByRole('progressbar');
      expect(shimmerOf(progressbar)).toBeNull();
      expect(progressbar).not.toHaveAttribute('aria-busy');
    });

    it('ignores active when indeterminate', () => {
      render(<ProgressBar aria-label="Progress" indeterminate active />);

      const progressbar = screen.getByRole('progressbar');
      expect(shimmerOf(progressbar)).toBeNull();
      expect(progressbar).not.toHaveAttribute('aria-busy');
      expect(progressbar).not.toHaveAttribute('aria-valuenow');
      expect(progressbar.firstElementChild).toHaveClass('animate-progress-indeterminate');
    });

    it('shows the value label as text while active', () => {
      render(<ProgressBar aria-label="Progress" value={42} active valueLabel="42%, in progress" />);
      expect(screen.getByText('42%, in progress')).toBeInTheDocument();
    });

    it('uses ariaValueText for aria-valuetext only and keeps the visible percent', () => {
      render(
        <ProgressBar
          aria-label="Progress"
          value={42}
          active
          showValue
          ariaValueText="42%, in progress"
        />,
      );

      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '42%, in progress');
      expect(screen.getByText('42%')).toBeInTheDocument();
      expect(screen.queryByText('42%, in progress')).not.toBeInTheDocument();
    });

    it('prefers ariaValueText over a valueLabel string for aria-valuetext', () => {
      render(
        <ProgressBar
          aria-label="Progress"
          value={3}
          max={10}
          valueLabel="3 of 10"
          ariaValueText="busy"
        />,
      );

      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'busy');
      expect(screen.getByText('3 of 10')).toBeInTheDocument();
    });

    it('falls back to the percent for aria-valuetext when no label is shown', () => {
      render(<ProgressBar aria-label="Progress" value={42} />);
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '42%');
    });

    it('omits aria-valuetext when indeterminate even with ariaValueText', () => {
      render(<ProgressBar aria-label="Progress" indeterminate ariaValueText="busy" />);
      expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuetext');
    });

    it('disables the shimmer under prefers-reduced-motion', () => {
      expect(keyframesCss).toMatch(
        /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.animate-progress-shimmer\s*\{[^}]*animation:\s*none/,
      );
    });
  });
});
