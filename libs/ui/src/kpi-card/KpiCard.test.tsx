import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { generateSparklinePath } from './kpi-card.utils';
import {
  KpiCard,
  KpiCardBody,
  KpiCardDelta,
  KpiCardHeader,
  KpiCardLabel,
  KpiCardSparkline,
  KpiCardValue,
} from './KpiCard';

describe('generateSparklinePath', () => {
  it('returns empty string for empty data', () => {
    expect(generateSparklinePath([])).toBe('');
  });

  it('returns horizontal line for single data point', () => {
    expect(generateSparklinePath([50], 94, 35)).toBe('M 0 17.5 L 94 17.5');
  });

  it('generates smooth cubic bezier path for multiple points', () => {
    const path = generateSparklinePath([10, 20, 30], 94, 35);
    expect(path).toContain('M 0');
    expect(path).toContain('C');
    expect(path).toContain('94 3');
  });
});

// The sparkline svg is aria-hidden, so it is found by tag, not by role or a fixed test id.
const sparklines = (root: HTMLElement): SVGSVGElement[] =>
  Array.from(root.querySelectorAll('svg[aria-hidden="true"]'));

describe('KpiCard Component', () => {
  it('renders label, icon, value, unit, and delta correctly via props', () => {
    const { container } = render(
      <KpiCard
        label="Players online"
        icon={<span data-testid="icon">ICON</span>}
        value={48}
        unit="/ 60"
        delta="↗ 12 players from yesterday"
        trend="positive"
        sparkline={[10, 20, 30, 40]}
        data-testid="kpi"
      />,
    );

    expect(screen.getByText('Players online')).toBeInTheDocument();
    expect(screen.getByTestId('icon')).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();
    expect(screen.getByText('/ 60')).toBeInTheDocument();
    expect(screen.getByText('↗ 12 players from yesterday')).toBeInTheDocument();
    expect(sparklines(container)).toHaveLength(1);
  });

  it('applies semantic trend text color classes', () => {
    const { rerender } = render(
      <KpiCard label="Latency" value={38} delta="Drop" trend="positive" />,
    );
    expect(screen.getByText('Drop')).toHaveClass('text-[var(--color-status-success)]');

    rerender(<KpiCard label="Latency" value={38} delta="Spike" trend="negative" />);
    expect(screen.getByText('Spike')).toHaveClass('text-[var(--color-status-danger)]');

    rerender(<KpiCard label="Latency" value={38} delta="Warn" trend="warning" />);
    expect(screen.getByText('Warn')).toHaveClass('text-[var(--color-status-warning)]');

    rerender(<KpiCard label="Latency" value={38} delta="Neutral" trend="neutral" />);
    expect(screen.getByText('Neutral')).toHaveClass('text-[var(--color-text-muted)]');
  });

  it('renders custom sparkline ReactNode when provided', () => {
    render(
      <KpiCard
        label="Metric"
        value={100}
        sparkline={<div data-testid="custom-sparkline">CUSTOM</div>}
      />,
    );

    expect(screen.getByTestId('custom-sparkline')).toBeInTheDocument();
  });

  it('renders loading skeleton when isLoading is true and hides metrics', () => {
    const { container } = render(
      <KpiCard label="Hidden Label" value="Hidden Value" delta="Hidden Delta" isLoading />,
    );

    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    expect(screen.queryByText('Hidden Label')).not.toBeInTheDocument();
    expect(screen.queryByText('Hidden Value')).not.toBeInTheDocument();
  });

  it('renders slot-based compound components properly', () => {
    const { container } = render(
      <KpiCard data-testid="kpi">
        <KpiCard.Header data-testid="kpi-header">
          <KpiCard.Label>Server FPS</KpiCard.Label>
          <span data-testid="kpi-icon">ACTIVITY</span>
        </KpiCard.Header>
        <KpiCard.Body data-testid="kpi-body">
          <div>
            <KpiCard.Value unit="/ 60">59.8</KpiCard.Value>
            <KpiCard.Delta trend="positive">Stable · Optimal</KpiCard.Delta>
          </div>
          <KpiCard.Sparkline data={[50, 55, 60]} />
        </KpiCard.Body>
      </KpiCard>,
    );

    expect(screen.getByTestId('kpi-header')).toBeInTheDocument();
    expect(screen.getByText('Server FPS')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-icon')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-body')).toBeInTheDocument();
    expect(screen.getByText('59.8')).toBeInTheDocument();
    expect(screen.getByText('/ 60')).toBeInTheDocument();
    expect(screen.getByText('Stable · Optimal')).toBeInTheDocument();
    expect(sparklines(container)).toHaveLength(1);
  });

  it('puts no fixed data-testid on the sparkline or the loading skeleton (R-BLK-9)', () => {
    const { container, rerender } = render(
      <KpiCard label="FPS" value={60} sparkline={[50, 55, 60]} />,
    );
    expect(container.querySelector('svg')).not.toHaveAttribute('data-testid');

    rerender(<KpiCard label="FPS" value={60} isLoading />);
    expect(container.querySelector('[data-testid]')).toBeNull();
  });

  it('lands a caller-passed data-testid on the root element (R-BLK-9)', () => {
    const { container } = render(<KpiCard label="FPS" value={60} data-testid="my-kpi" />);
    expect(screen.getByTestId('my-kpi')).toBe(container.firstElementChild);
  });

  it('renders named subcomponents identically', () => {
    render(
      <KpiCard>
        <KpiCardHeader>
          <KpiCardLabel>Memory</KpiCardLabel>
        </KpiCardHeader>
        <KpiCardBody>
          <KpiCardValue unit="GB">6.2</KpiCardValue>
          <KpiCardDelta trend="warning">Elevated</KpiCardDelta>
          <KpiCardSparkline data={[4, 5, 6]} />
        </KpiCardBody>
      </KpiCard>,
    );

    expect(screen.getByText('Memory')).toBeInTheDocument();
    expect(screen.getByText('6.2')).toBeInTheDocument();
    expect(screen.getByText('GB')).toBeInTheDocument();
    expect(screen.getByText('Elevated')).toBeInTheDocument();
  });

  it('forwards refs correctly', () => {
    const cardRef = createRef<HTMLDivElement>();
    const valueRef = createRef<HTMLDivElement>();

    render(
      <KpiCard ref={cardRef}>
        <KpiCard.Value ref={valueRef}>42</KpiCard.Value>
      </KpiCard>,
    );

    expect(cardRef.current).toBeInstanceOf(HTMLDivElement);
    expect(valueRef.current).toBeInstanceOf(HTMLDivElement);
  });

  it('marks sparkline SVG with aria-hidden="true" for data arrays and custom SVG children', () => {
    const { container, rerender } = render(
      <KpiCard label="Network In" value="45 MB/s" sparkline={[10, 20, 30]} />,
    );

    expect(container.querySelectorAll('svg')).toHaveLength(1);
    expect(sparklines(container)).toHaveLength(1);

    rerender(
      <KpiCard
        label="Network Out"
        value="12 MB/s"
        sparkline={
          <KpiCard.Sparkline>
            <path d="M 0 0 L 10 10" />
          </KpiCard.Sparkline>
        }
      />,
    );

    expect(container.querySelectorAll('svg')).toHaveLength(1);
    expect(sparklines(container)).toHaveLength(1);
  });

  // jsdom has no layout: this pins the rules that let the sparkline shrink and wrap.
  it('lets the sparkline shrink up to its width and wrap below a long value', () => {
    const { container } = render(
      <KpiCard data-testid="kpi">
        <KpiCard.Body data-testid="body">
          <KpiCard.Value>12,345</KpiCard.Value>
          <KpiCard.Sparkline data={[1, 2, 3]} />
        </KpiCard.Body>
      </KpiCard>,
    );
    const [svg] = sparklines(container);

    expect(screen.getByTestId('body')).toHaveClass('flex-wrap');
    expect(svg).toHaveClass('grow', 'basis-12', 'min-w-0');
    expect(svg).not.toHaveClass('shrink-0');
    expect(svg).toHaveStyle({ maxWidth: '94px' });
    expect(svg).toHaveAttribute('preserveAspectRatio', 'none');
    expect(svg?.querySelector('path')).toHaveAttribute('vector-effect', 'non-scaling-stroke');
  });

  it('uses CSS custom property variables for sparkline strokes across trends', () => {
    const { container, rerender } = render(
      <KpiCard label="FPS" value={60} trend="positive" sparkline={[50, 55, 60]} />,
    );

    let path = container.querySelector('svg path');
    expect(path).toHaveAttribute('stroke', 'var(--color-status-success)');

    rerender(<KpiCard label="FPS" value={20} trend="negative" sparkline={[50, 35, 20]} />);
    path = container.querySelector('svg path');
    expect(path).toHaveAttribute('stroke', 'var(--color-status-danger)');

    rerender(<KpiCard label="FPS" value={40} trend="warning" sparkline={[50, 45, 40]} />);
    path = container.querySelector('svg path');
    expect(path).toHaveAttribute('stroke', 'var(--color-status-warning)');

    rerender(<KpiCard label="FPS" value={50} trend="neutral" sparkline={[50, 50, 50]} />);
    path = container.querySelector('svg path');
    expect(path).toHaveAttribute('stroke', 'var(--color-chart-teal)');
  });
});
