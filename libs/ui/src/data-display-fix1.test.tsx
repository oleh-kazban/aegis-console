import { useState } from 'react';

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { Card } from './card/Card';
import { HeroBanner } from './hero-banner/HeroBanner';
import { KpiCard } from './kpi-card/KpiCard';
import { Table, TableBody, TableHead, TableHeader, TableRow } from './table/Table';
import { TabList, Tabs, TabTrigger } from './tabs/Tabs';

// Fix iteration 1 of the data-display code review: CR-1, CR-3, CR-5, CR-6, CR-8.

describe('HeroBanner backgroundImage escaping (CR-1)', () => {
  const imageOf = (root: HTMLElement): string =>
    Array.from(root.querySelectorAll<HTMLElement>('*'))
      .map(el => el.style.backgroundImage || el.style.getPropertyValue('--hero-image'))
      .join(' ');

  it('keeps an already-escaped URL unchanged', () => {
    const { container } = render(<HeroBanner backgroundImage="/img/a%20b.png" title="T" />);

    expect(imageOf(container)).toContain('a%20b.png');
    expect(imageOf(container)).not.toContain('%2520');
  });

  it('does not throw for a lone surrogate', () => {
    expect(() => render(<HeroBanner backgroundImage={'\uD800.png'} title="T" />)).not.toThrow();
  });

  it('still escapes backslash, CR and LF so the token cannot end early', () => {
    const { container } = render(<HeroBanner backgroundImage={'a\\b\rc\nd.png'} title="T" />);
    const image = imageOf(container);

    expect(image).not.toMatch(/[\r\n]/);
    expect(image).not.toContain('a\\b');
  });
});

describe('Table loading columns (CR-3)', () => {
  const renderLoading = (loadingColumns?: number) =>
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>A</TableHead>
            <TableHead>B</TableHead>
            <TableHead>C</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody isLoading loadingRows={1} loadingColumns={loadingColumns} />
      </Table>,
    );

  const cellsOf = () => {
    const [, body] = screen.getAllByRole('rowgroup');
    return within(body).getAllByRole('cell');
  };

  it('spans the skeleton cell over loadingColumns', () => {
    renderLoading(3);

    expect(cellsOf()[0]).toHaveAttribute('colspan', '3');
  });

  it('defaults the skeleton cell span to 1', () => {
    renderLoading();

    const span = cellsOf()[0].getAttribute('colspan');
    expect(span === null || span === '1').toBe(true);
  });

  it('never uses a colSpan of 1000', () => {
    const { container } = renderLoading(2);

    expect(container.querySelector('[colspan="1000"]')).toBeNull();
  });
});

describe('Card body wrapper (CR-5)', () => {
  it('wraps a child of 0 in the spaced body wrapper under a header', () => {
    render(<Card title="Title">{0}</Card>);

    const zero = screen.getByText('0');
    expect(zero.tagName).toBe('DIV');
    expect(zero).toHaveClass('mt-4');
  });

  it('wraps a child of 0 in its own body wrapper without a header', () => {
    render(<Card>{0}</Card>);

    expect(screen.getByText('0')).not.toHaveClass('rounded-xl');
  });

  it.each([null, false, undefined])('renders no body wrapper for %s', empty => {
    render(
      <Card title="Title" id="card">
        {empty}
      </Card>,
    );

    const card = document.getElementById('card');
    // Only the header div remains.
    expect(card?.children).toHaveLength(1);
  });
});

describe('Compound Tabs with late triggers (CR-6)', () => {
  function Late() {
    const [show, setShow] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setShow(true)}>
          add
        </button>
        <Tabs>
          <TabList aria-label="Late">{show && <TabTrigger value="a">A</TabTrigger>}</TabList>
        </Tabs>
      </>
    );
  }

  it('activates and makes tabbable a trigger that mounts after the first render', async () => {
    const user = userEvent.setup();
    render(<Late />);
    await user.click(screen.getByRole('button', { name: 'add' }));

    const tab = screen.getByRole('tab', { name: 'A' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveAttribute('tabindex', '0');
  });
});

describe('KpiCard group role (CR-8)', () => {
  it('has no role without a name', () => {
    render(<KpiCard value={1} data-testid="kpi" />);

    expect(screen.getByTestId('kpi')).not.toHaveAttribute('role');
  });

  it.each([
    ['aria-label', { 'aria-label': 'Players' }],
    ['aria-labelledby', { 'aria-labelledby': 'kpi-name' }],
    ['label', { label: 'Players' }],
  ])('is a group when named by %s', (_name, props) => {
    render(<KpiCard value={1} data-testid="kpi" {...props} />);

    expect(screen.getByTestId('kpi')).toHaveAttribute('role', 'group');
  });
});
