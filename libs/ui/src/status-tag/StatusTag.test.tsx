import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import { Activity, ShieldCheck } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { Tag } from '../tag/Tag';

import { StatusTag } from './StatusTag';

describe('StatusTag', () => {
  it('renders default domain status labels when no children are provided', () => {
    const { rerender } = render(<StatusTag status="online" />);
    expect(screen.getByText('Online')).toBeInTheDocument();

    rerender(<StatusTag status="offline" />);
    expect(screen.getByText('Offline')).toBeInTheDocument();

    rerender(<StatusTag status="restarting" />);
    expect(screen.getByText('Restarting')).toBeInTheDocument();

    rerender(<StatusTag status="stopped" />);
    expect(screen.getByText('Stopped')).toBeInTheDocument();
  });

  it('renders custom children and role status', () => {
    render(
      <StatusTag role="status" status="success">
        Running (32/60)
      </StatusTag>,
    );

    const badge = screen.getByRole('status');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveTextContent('Running (32/60)');
  });

  it('renders text via label prop when children is not provided', () => {
    render(<StatusTag role="status" status="info" label="Deploying" />);

    const badge = screen.getByRole('status');
    expect(badge).toHaveTextContent('Deploying');
  });

  it('shares the Tag color classes for every variant (R-BLK-5)', () => {
    const variants = ['subtle', 'solid', 'outline'] as const;
    for (const variant of variants) {
      const { unmount } = render(
        <>
          <Tag color="info" variant={variant}>
            tag-info
          </Tag>
          <StatusTag status="info" variant={variant} label="status-info" />
        </>,
      );
      const tagClasses = screen.getByText('tag-info').parentElement?.classList ?? [];
      const statusClasses = screen.getByText('status-info').parentElement?.classList;
      const tone = [...tagClasses].filter(c => c.includes('--color-'));
      expect(tone.length, variant).toBeGreaterThan(0);
      for (const c of tone) expect(statusClasses, `${variant} ${c}`).toContain(c);
      unmount();
    }
  });

  it('renders the neutral status with the default Tag look (R-BLK-5)', () => {
    render(
      <>
        <Tag>tag-default</Tag>
        <StatusTag status="neutral" label="status-neutral" />
      </>,
    );
    const tone = [...(screen.getByText('tag-default').parentElement?.classList ?? [])].filter(c =>
      c.includes('--color-'),
    );
    const statusClasses = screen.getByText('status-neutral').parentElement?.classList;
    expect(tone.length).toBeGreaterThan(0);
    for (const c of tone) expect(statusClasses).toContain(c);
  });

  it('suppresses telemetry indicator dot when dot={false}', () => {
    const { container, rerender } = render(<StatusTag status="online" dot={true} />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeInTheDocument();

    rerender(<StatusTag status="online" dot={false} />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('automatically applies pulsating radar ping for restarting and supports explicit ping override', () => {
    const { container, rerender } = render(<StatusTag status="restarting" />);
    expect(container.querySelector('.animate-ping')).toBeInTheDocument();

    rerender(<StatusTag status="restarting" ping={false} />);
    expect(container.querySelector('.animate-ping')).not.toBeInTheDocument();

    rerender(<StatusTag status="online" ping={true} />);
    expect(container.querySelector('.animate-ping')).toBeInTheDocument();
  });

  it('does not ping any non-restarting status by default', () => {
    const statuses = ['online', 'offline', 'stopped', 'success', 'danger', 'neutral'] as const;
    for (const status of statuses) {
      const { container, unmount } = render(<StatusTag status={status} />);
      expect(container.querySelector('.animate-ping'), status).toBeNull();
      unmount();
    }
  });

  it('switches the ping off for reduced motion', () => {
    const { container } = render(<StatusTag status="online" ping />);
    expect(container.querySelector('.animate-ping')).toHaveClass('motion-reduce:animate-none');
  });

  it('supports solid and outline variants across statuses', () => {
    const { rerender } = render(<StatusTag role="status" status="danger" variant="solid" />);
    let badge = screen.getByRole('status');
    expect(badge.className).toContain('bg-[var(--color-status-danger)]');

    rerender(<StatusTag role="status" status="warning" variant="outline" />);
    badge = screen.getByRole('status');
    expect(badge.className).toContain('border-[var(--color-status-warning)]');
    expect(badge.className).toContain('bg-transparent');
  });

  it('renders trailing icons as element and component', () => {
    const { rerender } = render(
      <StatusTag status="online" rightIcon={ShieldCheck}>
        Secured
      </StatusTag>,
    );
    expect(screen.getByText('Secured')).toBeInTheDocument();

    rerender(
      <StatusTag status="info" rightIcon={<Activity data-testid="activity-icon" />}>
        Active
      </StatusTag>,
    );
    expect(screen.getByTestId('activity-icon')).toBeInTheDocument();
  });

  it('forwards React 19 ref to root badge element', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<StatusTag ref={ref} status="online" />);

    expect(ref.current).toBeInstanceOf(HTMLSpanElement);
  });
});
