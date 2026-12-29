import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Card } from './card/Card';
import { EmptyState } from './empty-state/EmptyState';
import { HeroBanner } from './hero-banner/HeroBanner';
import { KpiCard } from './kpi-card/KpiCard';
import { ProgressBar } from './progress-bar/ProgressBar';
import { Skeleton } from './skeleton/Skeleton';
import { StatusTag } from './status-tag/StatusTag';
import { Tag } from './tag/Tag';
import { defaultMessages, UiMessagesProvider } from './messages';

// Part C1 of docs-internal/product/ui-controls-and-data-display.md: R-DSP-1 to R-DSP-4.

describe('StatusTag role is opt-in (R-DSP-1)', () => {
  it('renders no live region by default', () => {
    render(<StatusTag status="online" />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Online')).toBeInTheDocument();
  });

  it('renders a table-sized list of tags with no live regions', () => {
    render(
      <>
        <StatusTag status="online" />
        <StatusTag status="offline" />
        <StatusTag status="restarting" />
      </>,
    );

    expect(screen.queryAllByRole('status')).toHaveLength(0);
  });

  it('applies the role the consumer passes', () => {
    render(<StatusTag status="online" role="status" />);

    expect(screen.getByRole('status')).toHaveTextContent('Online');
  });
});

describe('Tag names (R-DSP-1, R-DSP-2)', () => {
  it('does not put aria-label on a plain span', () => {
    render(<Tag aria-label="Ignored name">Livonia</Tag>);

    expect(screen.getByText('Livonia').parentElement).not.toHaveAttribute('aria-label');
  });

  it('names the remove button from removeAriaLabel', () => {
    render(
      <Tag onRemove={() => undefined} removeAriaLabel="Drop Livonia">
        Livonia
      </Tag>,
    );

    expect(screen.getByRole('button', { name: 'Drop Livonia' })).toBeInTheDocument();
  });
});

describe('KpiCard (R-DSP-3)', () => {
  it('is a named group', () => {
    render(<KpiCard aria-label="Players online" label="Players" value={48} />);

    expect(screen.getByRole('group', { name: 'Players online' })).toBeInTheDocument();
  });

  it('marks the loading state busy with a visible-to-AT loading text', () => {
    render(<KpiCard aria-label="Players online" isLoading />);

    expect(screen.getByRole('group', { name: 'Players online' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.getByText('Loading')).toBeInTheDocument();
  });

  it('is not busy when loaded', () => {
    render(<KpiCard aria-label="Players online" label="Players" value={48} />);

    expect(screen.getByRole('group', { name: 'Players online' })).not.toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('has an English default for the loading text', () => {
    const messages = defaultMessages as unknown as { kpiCard?: { loading?: string } };

    expect(messages.kpiCard?.loading).toBe('Loading');
  });

  it('takes the loading text from the message provider', () => {
    const overrides = { kpiCard: { loading: 'Chargement' } } as never;
    const Wrapper = ({ children }: { children: ReactNode }) => (
      <UiMessagesProvider messages={overrides}>{children}</UiMessagesProvider>
    );
    render(<KpiCard aria-label="Joueurs" isLoading />, { wrapper: Wrapper });

    expect(screen.getByText('Chargement')).toBeInTheDocument();
  });

  it('draws the sparkline from data', () => {
    const { container } = render(<KpiCard label="Ping" value={1} sparkline={[1, 3, 2]} />);

    expect(container.querySelector('svg path')).not.toBeNull();
  });

  it('draws the sparkline from children', () => {
    const { container } = render(
      <KpiCard
        label="Ping"
        value={1}
        sparkline={
          <KpiCard.Sparkline>
            <circle r="2" />
          </KpiCard.Sparkline>
        }
      />,
    );

    expect(container.querySelector('svg circle')).not.toBeNull();
  });
});

describe('HeroBanner (R-DSP-3)', () => {
  const imageOf = (root: HTMLElement): string =>
    Array.from(root.querySelectorAll<HTMLElement>('*'))
      .map(el => el.style.backgroundImage || el.style.getPropertyValue('--hero-image'))
      .join(' ');

  it('keeps the background declaration valid for a URL with quotes and parentheses', () => {
    const { container } = render(<HeroBanner backgroundImage={'a\'b"(c).png'} title="Chernarus" />);

    // A raw `url('a'b"(c).png')` is an invalid declaration and is dropped by the style engine.
    expect(imageOf(container)).toMatch(/a(%27|')b/);
  });

  it('keeps a base scrim when a custom scrim class is passed', () => {
    const { container } = render(<HeroBanner scrimClassName="bg-red-500" title="Chernarus" />);

    expect(container.querySelectorAll('.absolute.inset-0').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('.bg-red-500')).not.toBeNull();
  });
});

describe('ProgressBar (R-DSP-3)', () => {
  it('is named by aria-label', () => {
    render(<ProgressBar value={40} aria-label="Upload" />);

    expect(screen.getByRole('progressbar', { name: 'Upload' })).toBeInTheDocument();
  });

  it('is named by label', () => {
    render(<ProgressBar value={40} label="Disk" />);

    expect(screen.getByRole('progressbar', { name: 'Disk' })).toBeInTheDocument();
  });

  it('puts extra props on the progressbar element', () => {
    render(<ProgressBar value={40} label="Disk" data-testid="pb" />);

    expect(screen.getByRole('progressbar')).toHaveAttribute('data-testid', 'pb');
  });

  it('gives the track a visible border', () => {
    render(<ProgressBar value={40} label="Disk" />);
    const classes = (screen.getByRole('progressbar').getAttribute('class') ?? '').split(/\s+/);

    expect(classes).toContain('border');
    expect(classes.some(c => c.startsWith('border-'))).toBe(true);
  });

  it('requires a name in the type', () => {
    const unnamed = () => (
      // @ts-expect-error label or aria-label is required
      <ProgressBar value={1} />
    );

    expect(typeof unnamed).toBe('function');
  });
});

describe('Skeleton announces once per loading area (R-DSP-3)', () => {
  it('a multi-line skeleton is one status region', () => {
    render(<Skeleton lines={4} />);

    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('a decorative skeleton has no role and is hidden', () => {
    const { container } = render(<Skeleton decorative />);
    const el = container.firstElementChild;

    expect(screen.queryByRole('status')).toBeNull();
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el).not.toHaveAttribute('role');
  });

  it('a multi-line decorative skeleton has no status', () => {
    render(<Skeleton lines={3} decorative />);

    expect(screen.queryAllByRole('status')).toHaveLength(0);
  });

  it('a placeholder of N decorative skeletons inside one status area gives one status', () => {
    render(
      <div role="status" aria-label="Loading servers">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} decorative />
        ))}
      </div>,
    );

    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('a placeholder of N decorative skeletons alone gives 0 statuses', () => {
    render(
      <>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} decorative />
        ))}
      </>,
    );

    expect(screen.queryAllByRole('status')).toHaveLength(0);
  });

  it('shortens the last line to 75% by default', () => {
    render(<Skeleton lines={3} />);
    const lines = Array.from(screen.getByRole('status').children);

    expect(lines[2]).toHaveStyle({ width: '75%' });
  });

  it('takes the last line width from lastLineWidth', () => {
    render(<Skeleton lines={3} lastLineWidth="40%" />);
    const lines = Array.from(screen.getByRole('status').children);

    expect(lines[1]).toHaveStyle({ width: '100%' });
    expect(lines[2]).toHaveStyle({ width: '40%' });
  });
});

describe('Card and EmptyState (R-DSP-4)', () => {
  it('renders a child of 0', () => {
    render(<Card>{0}</Card>);

    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('still renders nothing for an empty body', () => {
    const { container } = render(<Card>{null}</Card>);

    expect(container.textContent).toBe('');
  });

  it('EmptyState still shows its description', () => {
    render(<EmptyState title="Nothing" description="Add a server" />);

    expect(screen.getByText('Add a server')).toBeInTheDocument();
  });
});

// ---- Source scans: hardcoded sizes become tokens ----

const sources = import.meta.glob(
  [
    './tag/Tag.tsx',
    './kpi-card/KpiCard.tsx',
    './hero-banner/HeroBanner.tsx',
    './progress-bar/ProgressBar.tsx',
    './skeleton/Skeleton.tsx',
    './skeleton/skeleton.utils.ts',
    './card/Card.tsx',
    './empty-state/EmptyState.tsx',
    './empty-state/empty-state.utils.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const source = (name: string): string =>
  (sources[name] ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(l => !l.trimStart().startsWith('//'))
    .join('\n');

describe('hardcoded sizes are tokens (R-DSP-2 to R-DSP-4)', () => {
  it('sanity: the scan sees the sources', () => {
    expect(source('./kpi-card/KpiCard.tsx').length).toBeGreaterThan(100);
  });

  it.each([
    ['./tag/Tag.tsx', /-mr-\[/],
    ['./kpi-card/KpiCard.tsx', /min-h-\[114px\]|text-\[27px\]/],
    ['./hero-banner/HeroBanner.tsx', /text-\[32px\]|min-h-\[180px\]|text-\[10px\]|text-\[13px\]/],
    ['./progress-bar/ProgressBar.tsx', /text-\[11px\]/],
    ['./skeleton/skeleton.utils.ts', /via-white\/15/],
    ['./card/Card.tsx', /\bp-5\b/],
    ['./empty-state/EmptyState.tsx', /max-w-(sm|md)\b|sm:text-\[13px\]/],
    ['./empty-state/empty-state.utils.ts', /max-w-(sm|md)\b|sm:text-\[13px\]/],
  ])('%s has no hardcoded literal %s', (file, pattern) => {
    expect(source(file)).not.toMatch(pattern);
  });

  it('KpiCard draws the sparkline svg from one element', () => {
    expect(source('./kpi-card/KpiCard.tsx').match(/<svg\b/g) ?? []).toHaveLength(1);
  });

  it('Card does not cast its ref', () => {
    expect(source('./card/Card.tsx')).not.toMatch(/ref as /);
  });
});
