/// <reference types="vite/client" />
import { createRef, memo, type ReactNode, useRef, useState } from 'react';

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { BreadcrumbLink, Breadcrumbs } from './breadcrumbs/Breadcrumbs';
import type { BreadcrumbItemData } from './breadcrumbs/Breadcrumbs.types';
import { Table, TableBody, TableEmpty, TableHead, TableHeader, TableRow } from './table/Table';
import type { TableColumnItem, TableEmptyProps, TableSortDirection } from './table/Table.types';
import { TableColumnVisibility } from './table/TableColumnVisibility';
import { TabContent, TabList, Tabs, TabTrigger } from './tabs/Tabs';
import { useTabsContext } from './tabs/TabsContext';
import { defaultMessages, UiMessagesProvider } from './messages';

// Part C2 of docs-internal/product/ui-controls-and-data-display.md: R-DSP-5 to R-DSP-8.
// Assumed names (not in the spec): TableBody `isLoading` and `loadingRows` (default 5),
// messages.table.loading, messages.table.columnMoved, messages.breadcrumbs.showLess.

const sources = import.meta.glob('./tabs/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const withMessages = (messages: unknown) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <UiMessagesProvider messages={messages as never}>{children}</UiMessagesProvider>;
  };

/* ------------------------------------------------------------------ R-DSP-5 Table */

describe('Table head props and sort state (R-DSP-5)', () => {
  it('sorts on Enter and still calls the consumer onKeyDown', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="asc" onSort={onSort} onKeyDown={onKeyDown}>
              Name
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    within(screen.getByRole('columnheader')).getByRole('button').focus();
    await user.keyboard('{Enter}');

    expect(onSort).toHaveBeenCalledTimes(1);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it('sorts on click and still calls the consumer onClick', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    const onClick = vi.fn();
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="asc" onSort={onSort} onClick={onClick}>
              Name
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    await user.click(within(screen.getByRole('columnheader')).getByRole('button'));

    expect(onSort).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('maps the three sort states to aria-sort values', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="asc" onSort={vi.fn()}>
              A
            </TableHead>
            <TableHead sortDirection="desc" onSort={vi.fn()}>
              B
            </TableHead>
            <TableHead sortDirection="none" onSort={vi.fn()}>
              C
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    expect(screen.getByRole('columnheader', { name: 'A' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    expect(screen.getByRole('columnheader', { name: 'B' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    expect(screen.getByRole('columnheader', { name: 'C' })).toHaveAttribute('aria-sort', 'none');
  });

  it('makes a head sortable from onSort alone', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead onSort={vi.fn()}>Sortable</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    const head = screen.getByRole('columnheader');
    expect(within(head).getByRole('button')).toBeInTheDocument();
    expect(head).toHaveAttribute('aria-sort', 'none');
  });

  it('renders no button and no aria-sort on a head without onSort', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Plain</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    const head = screen.getByRole('columnheader');
    expect(within(head).queryByRole('button')).toBeNull();
    expect(head).not.toHaveAttribute('aria-sort');
  });

  it('renders no button on a head that has a sortDirection but no onSort', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="asc">Not sortable</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    expect(within(screen.getByRole('columnheader')).queryByRole('button')).toBeNull();
  });

  it('types the sort state as asc, desc or none only (type test, red under typecheck)', () => {
    expectTypeOf<TableSortDirection>().toEqualTypeOf<'asc' | 'desc' | 'none'>();
    render(
      <Table>
        <TableHeader>
          <TableRow>
            {/* @ts-expect-error false is no longer a sort state */}
            <TableHead sortDirection={false} onSort={vi.fn()}>
              F
            </TableHead>
            {/* @ts-expect-error null is no longer a sort state */}
            <TableHead sortDirection={null} onSort={vi.fn()}>
              N
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );
    // Runtime: neither value is an active sort.
    for (const head of screen.getAllByRole('columnheader')) {
      expect(head).not.toHaveAttribute('aria-sort', 'ascending');
      expect(head).not.toHaveAttribute('aria-sort', 'descending');
    }
  });
});

describe('TableEmpty props (R-DSP-5)', () => {
  it('drops the unused children, aria-label and data-testid props (type test, red under typecheck)', () => {
    expectTypeOf<TableEmptyProps>().not.toHaveProperty('children');
    expectTypeOf<TableEmptyProps>().not.toHaveProperty('aria-label');
    expectTypeOf<TableEmptyProps>().not.toHaveProperty('data-testid');
    render(
      <Table>
        <TableBody>
          {/* @ts-expect-error children is no longer a TableEmpty prop */}
          <TableEmpty colSpan={1}>ignored</TableEmpty>
        </TableBody>
      </Table>,
    );
    expect(screen.getByText('No records found')).toBeInTheDocument();
  });
});

describe('TableColumnVisibility ids (R-DSP-5)', () => {
  const columns: TableColumnItem[] = [
    { id: 'name', label: 'Name', isVisible: true, canHide: false },
    { id: 'category', label: 'Category', isVisible: true },
  ];

  it('gives the same column a different checkbox id in two tables on one page', async () => {
    const user = userEvent.setup();
    render(
      <>
        <TableColumnVisibility columns={columns} onColumnVisibilityChange={vi.fn()} />
        <TableColumnVisibility columns={columns} onColumnVisibilityChange={vi.fn()} />
      </>,
    );
    const triggers = screen.getAllByRole('button', { name: /columns/i });

    await user.click(triggers[0]);
    const firstId = screen.getByLabelText('Category').id;
    await user.keyboard('{Escape}');

    await user.click(triggers[1]);
    const secondId = screen.getByLabelText('Category').id;

    expect(firstId).not.toBe('');
    expect(secondId).not.toBe('');
    expect(firstId).not.toBe(secondId);
  });

  it('gives every checkbox in one table its own id', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={columns} onColumnVisibilityChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /columns/i }));

    const ids = screen.getAllByRole('checkbox').map(box => box.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('Table loading state (R-DSP-5)', () => {
  const renderLoading = (loadingRows?: number, wrapper?: ReturnType<typeof withMessages>) =>
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>A</TableHead>
            <TableHead>B</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody isLoading loadingRows={loadingRows} />
      </Table>,
      { wrapper },
    );

  it('renders 5 skeleton rows by default', () => {
    renderLoading();

    const [, body] = screen.getAllByRole('rowgroup');
    expect(within(body).getAllByRole('row')).toHaveLength(5);
  });

  it('renders loadingRows skeleton rows', () => {
    renderLoading(3);

    const [, body] = screen.getAllByRole('rowgroup');
    expect(within(body).getAllByRole('row')).toHaveLength(3);
  });

  it('marks the body busy', () => {
    renderLoading();

    const [, body] = screen.getAllByRole('rowgroup');
    expect(body).toHaveAttribute('aria-busy', 'true');
  });

  it('is not busy and shows no skeleton when it is not loading', () => {
    render(
      <Table>
        <TableBody>
          <TableRow>
            <td>Row</td>
          </TableRow>
        </TableBody>
      </Table>,
    );

    expect(screen.getByRole('rowgroup')).not.toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('announces loading once with exactly one status region', () => {
    renderLoading(4);

    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveTextContent('Loading');
  });

  it('takes the loading text from the messages', () => {
    renderLoading(2, withMessages({ table: { loading: 'Chargement' } }));

    expect(screen.getByRole('status')).toHaveTextContent('Chargement');
  });

  it('has a default loading message of Loading', () => {
    expect(defaultMessages.table.loading).toBe('Loading');
  });
});

/* ------------------------------------------------------------------ R-DSP-6 Tabs */

describe('Tabs (R-DSP-6)', () => {
  it('moves arrow focus in DOM order when a tab mounts later in the middle', async () => {
    const user = userEvent.setup();
    function Late() {
      const [show, setShow] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setShow(true)}>
            add
          </button>
          <Tabs defaultValue="a">
            <TabList aria-label="Late">
              <TabTrigger value="a">A</TabTrigger>
              {show && <TabTrigger value="b">B</TabTrigger>}
              <TabTrigger value="c">C</TabTrigger>
            </TabList>
          </Tabs>
        </>
      );
    }
    render(<Late />);
    await user.click(screen.getByRole('button', { name: 'add' }));

    screen.getByRole('tab', { name: 'A' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'B' })).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'C' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'A' })).toHaveFocus();
  });

  it('sets aria-controls only for mounted panels', () => {
    render(
      <Tabs defaultValue="one">
        <TabList aria-label="Panels">
          <TabTrigger value="one">One</TabTrigger>
          <TabTrigger value="two">Two</TabTrigger>
        </TabList>
        <TabContent value="one">First panel</TabContent>
        <TabContent value="two">Second panel</TabContent>
      </Tabs>,
    );

    const active = screen.getByRole('tab', { name: 'One' });
    const inactive = screen.getByRole('tab', { name: 'Two' });
    const panel = screen.getByRole('tabpanel');
    expect(active).toHaveAttribute('aria-controls', panel.id);
    expect(inactive).not.toHaveAttribute('aria-controls');
  });

  it('sets aria-controls on an inactive tab whose panel is force mounted', () => {
    render(
      <Tabs defaultValue="one">
        <TabList aria-label="Panels">
          <TabTrigger value="one">One</TabTrigger>
          <TabTrigger value="two">Two</TabTrigger>
        </TabList>
        <TabContent value="one" forceMount>
          First panel
        </TabContent>
        <TabContent value="two" forceMount>
          Second panel
        </TabContent>
      </Tabs>,
    );

    const hiddenPanel = screen.getAllByRole('tabpanel', { hidden: true })[1];
    expect(screen.getByRole('tab', { name: 'Two' })).toHaveAttribute(
      'aria-controls',
      hiddenPanel.id,
    );
  });

  it('points every aria-controls at an element in the document', () => {
    render(
      <Tabs
        items={[
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ]}
        aria-label="No panels"
      />,
    );

    for (const tab of screen.getAllByRole('tab')) {
      const target = tab.getAttribute('aria-controls');
      if (target !== null) expect(document.getElementById(target)).not.toBeNull();
    }
  });

  it('includes the count in the accessible name', () => {
    render(<Tabs items={[{ id: 'mods', label: 'Mods', count: 12 }]} aria-label="Counts" />);

    expect(screen.getByRole('tab', { name: /Mods\s*12/ })).toBeInTheDocument();
  });

  it('includes a zero count in the accessible name', () => {
    render(<Tabs items={[{ id: 'mods', label: 'Mods', count: 0 }]} aria-label="Counts" />);

    expect(screen.getByRole('tab', { name: /Mods\s*0/ })).toBeInTheDocument();
  });

  it('has one aria-label prop and no ariaLabel (type test, red under typecheck)', () => {
    render(
      <>
        {/* @ts-expect-error ariaLabel is removed from Tabs */}
        <Tabs items={[{ id: 'a', label: 'A' }]} ariaLabel="Old name" />
        <Tabs defaultValue="a">
          {/* @ts-expect-error ariaLabel is removed from TabList */}
          <TabList ariaLabel="Old list">
            <TabTrigger value="a">A</TabTrigger>
          </TabList>
        </Tabs>
      </>,
    );
    for (const list of screen.getAllByRole('tablist')) {
      expect(list).not.toHaveAttribute('aria-label');
    }
  });

  it('names the tab list from aria-label on Tabs and on TabList', () => {
    render(
      <>
        <Tabs items={[{ id: 'a', label: 'A' }]} aria-label="From Tabs" />
        <Tabs defaultValue="a">
          <TabList aria-label="From TabList">
            <TabTrigger value="a">A</TabTrigger>
          </TabList>
        </Tabs>
      </>,
    );

    expect(screen.getByRole('tablist', { name: 'From Tabs' })).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'From TabList' })).toBeInTheDocument();
  });

  it('skips a disabled first item for the default tab (items API)', () => {
    render(
      <Tabs
        aria-label="Default"
        items={[
          { id: 'a', label: 'A', disabled: true },
          { id: 'b', label: 'B' },
          { id: 'c', label: 'C' },
        ]}
      />,
    );

    expect(screen.getByRole('tab', { name: 'B' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'A' })).toHaveAttribute('aria-selected', 'false');
  });

  it('activates the first enabled tab with the compound API and no defaultValue', () => {
    render(
      <Tabs>
        <TabList aria-label="Compound">
          <TabTrigger value="a" disabled>
            A
          </TabTrigger>
          <TabTrigger value="b">B</TabTrigger>
        </TabList>
        <TabContent value="a">Panel A</TabContent>
        <TabContent value="b">Panel B</TabContent>
      </Tabs>,
    );

    expect(screen.getByRole('tab', { name: 'B' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel B');
  });

  it('activates the first tab with the compound API and no defaultValue', () => {
    render(
      <Tabs>
        <TabList aria-label="Compound">
          <TabTrigger value="a">A</TabTrigger>
          <TabTrigger value="b">B</TabTrigger>
        </TabList>
      </Tabs>,
    );

    expect(screen.getByRole('tab', { name: 'A' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the default spacing when containerClassName is set', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <Tabs ref={ref} containerClassName="custom-container" items={[{ id: 'a', label: 'A' }]} />,
    );

    expect(ref.current).toHaveClass('space-y-4');
    expect(ref.current).toHaveClass('custom-container');
  });

  it('does not re-render a context consumer when the parent re-renders with the same props', async () => {
    const user = userEvent.setup();
    const renders = { count: 0 };
    const Probe = memo(function Probe() {
      useTabsContext();
      renders.count += 1;
      return null;
    });
    const items = [{ id: 'a', label: 'A' }];
    const probe = <Probe />;
    function Parent() {
      const [, setTick] = useState(0);
      const tick = useRef(() => setTick(n => n + 1));
      return (
        <>
          <button type="button" onClick={tick.current}>
            tick
          </button>
          <Tabs items={items} aria-label="Memo">
            {probe}
          </Tabs>
        </>
      );
    }
    render(<Parent />);
    const before = renders.count;

    await user.click(screen.getByRole('button', { name: 'tick' }));

    expect(renders.count).toBe(before);
  });

  it('has no unchecked label cast and no ref-merge copy in the tabs sources', () => {
    const production = Object.entries(sources).filter(([path]) => !/\.(test|stories)\./.test(path));
    expect(production.length).toBeGreaterThan(0);
    for (const [path, source] of production) {
      expect(source, path).not.toContain('item.label as ReactNode');
      expect(source, path).not.toContain("'current' in");
    }
  });
});

/* ------------------------------------------------------------------ R-DSP-7 Breadcrumbs */

const LONG_ITEMS: BreadcrumbItemData[] = [
  { id: '1', label: 'One', href: '/1' },
  { id: '2', label: 'Two', href: '/2' },
  { id: '3', label: 'Three', href: '/3' },
  { id: '4', label: 'Four', href: '/4' },
  { id: '5', label: 'Five' },
];

describe('BreadcrumbLink asChild (R-DSP-7)', () => {
  it('forwards href, onClick, aria-label, title and ref to the child', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const ref = createRef<HTMLAnchorElement>();
    render(
      <BreadcrumbLink
        asChild
        href="/servers"
        onClick={onClick}
        aria-label="Go to servers"
        title="Servers"
        ref={ref}
      >
        <a data-testid="child">Servers</a>
      </BreadcrumbLink>,
    );

    const child = screen.getByTestId('child');
    expect(child).toHaveAttribute('href', '/servers');
    expect(child).toHaveAttribute('aria-label', 'Go to servers');
    expect(child).toHaveAttribute('title', 'Servers');
    expect(ref.current).toBe(child);

    await user.click(child);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('calls both its own onClick and the onClick of the child', async () => {
    const user = userEvent.setup();
    const own = vi.fn();
    const childClick = vi.fn();
    render(
      <BreadcrumbLink asChild onClick={own}>
        <a href="/x" onClick={childClick}>
          X
        </a>
      </BreadcrumbLink>,
    );

    await user.click(screen.getByRole('link', { name: 'X' }));

    expect(own).toHaveBeenCalledTimes(1);
    expect(childClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the props of a router-link child and merges the class names', () => {
    function RouterLink({
      to,
      children,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      className?: string;
    }) {
      return (
        <a href={to} data-router="yes" {...rest}>
          {children}
        </a>
      );
    }
    render(
      <BreadcrumbLink asChild aria-label="Servers page" className="extra">
        <RouterLink to="/dashboard" className="own">
          Servers
        </RouterLink>
      </BreadcrumbLink>,
    );

    const link = screen.getByRole('link', { name: 'Servers page' });
    expect(link).toHaveAttribute('href', '/dashboard');
    expect(link).toHaveAttribute('data-router', 'yes');
    expect(link).toHaveClass('own');
    expect(link).toHaveClass('extra');
    expect(link).toHaveClass('hover:text-[var(--color-text-main)]');
  });
});

describe('Breadcrumbs collapse (R-DSP-7)', () => {
  it('collapses nothing when maxItems equals the item count', () => {
    render(<Breadcrumbs items={LONG_ITEMS} maxItems={5} />);

    expect(screen.queryByRole('button', { name: 'Show more breadcrumbs' })).toBeNull();
    for (const label of ['One', 'Two', 'Three', 'Four', 'Five']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('collapses nothing when maxItems is above the item count', () => {
    render(<Breadcrumbs items={LONG_ITEMS} maxItems={9} />);

    expect(screen.queryByRole('button', { name: 'Show more breadcrumbs' })).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });

  it('shows no ellipsis and no duplicate item when the kept items already cover the trail', () => {
    render(
      <Breadcrumbs
        items={LONG_ITEMS}
        maxItems={3}
        itemsBeforeCollapse={2}
        itemsAfterCollapse={3}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Show more breadcrumbs' })).toBeNull();
    for (const label of ['One', 'Two', 'Three', 'Four', 'Five']) {
      expect(screen.getAllByText(label)).toHaveLength(1);
    }
  });

  it('shows the ellipsis when exactly one item is hidden', () => {
    render(
      <Breadcrumbs
        items={LONG_ITEMS.slice(0, 3)}
        maxItems={2}
        itemsBeforeCollapse={1}
        itemsAfterCollapse={1}
      />,
    );

    expect(screen.getByRole('button', { name: 'Show more breadcrumbs' })).toBeInTheDocument();
    expect(screen.queryByText('Two')).toBeNull();
  });

  it('offers a control to collapse again after expanding', async () => {
    const user = userEvent.setup();
    expect(typeof defaultMessages.breadcrumbs.showLess).toBe('string');
    render(
      <Breadcrumbs
        items={LONG_ITEMS}
        maxItems={3}
        itemsBeforeCollapse={1}
        itemsAfterCollapse={1}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Show more breadcrumbs' }));
    expect(screen.getByText('Two')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more breadcrumbs' })).toBeNull();

    await user.click(screen.getByRole('button', { name: defaultMessages.breadcrumbs.showLess }));
    expect(screen.queryByText('Two')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show more breadcrumbs' })).toBeInTheDocument();
  });

  it('takes the ellipsis label from the messages', () => {
    render(
      <Breadcrumbs
        items={LONG_ITEMS}
        maxItems={3}
        itemsBeforeCollapse={1}
        itemsAfterCollapse={1}
      />,
      { wrapper: withMessages({ breadcrumbs: { label: 'Fil', showMore: 'Afficher plus' } }) },
    );

    expect(screen.getByRole('button', { name: 'Afficher plus' })).toBeInTheDocument();
  });
});

describe('Breadcrumbs current page (R-DSP-7)', () => {
  it('marks the last item with aria-current page and no link role or aria-disabled', () => {
    render(<Breadcrumbs items={LONG_ITEMS} />);

    const current = screen.getByText('Five');
    expect(current.tagName).toBe('SPAN');
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).not.toHaveAttribute('role');
    expect(current).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('link', { name: 'Five' })).toBeNull();
  });

  it('keeps only the earlier items as links', () => {
    render(<Breadcrumbs items={LONG_ITEMS} />);

    expect(screen.getAllByRole('link')).toHaveLength(4);
  });

  it('renders an ordered list of list items inside the navigation landmark', () => {
    render(<Breadcrumbs items={LONG_ITEMS} />);

    const list = within(screen.getByRole('navigation', { name: 'Breadcrumbs' })).getByRole('list');
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  });
});

/* ------------------------------------------------------------------ R-DSP-8 column move announcement */

describe('TableColumnVisibility announces moves (R-DSP-8)', () => {
  const initial: TableColumnItem[] = [
    { id: 'name', label: 'Name', isVisible: true, canHide: false },
    { id: 'category', label: 'Category', isVisible: true },
    { id: 'nominal', label: 'Nominal', isVisible: true },
    { id: 'min', label: 'Min', isVisible: true },
  ];

  function Harness() {
    const [columns, setColumns] = useState(initial);
    return (
      <TableColumnVisibility
        columns={columns}
        onColumnVisibilityChange={vi.fn()}
        onColumnsReorder={setColumns}
      />
    );
  }

  async function openAndFocusHandle(name: string) {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /columns/i }));
    screen.getByRole('button', { name: `Reorder ${name} column` }).focus();
    return user;
  }

  it('announces the new position politely after a keyboard move down', async () => {
    render(<Harness />);
    const user = await openAndFocusHandle('Category');

    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('status')).toHaveTextContent('Moved Category to position 3 of 4');
    expect(screen.getByRole('status')).not.toHaveAttribute('aria-live', 'assertive');
  });

  it('announces the new position after a keyboard move up', async () => {
    render(<Harness />);
    const user = await openAndFocusHandle('Min');

    await user.keyboard('{ArrowUp}');

    expect(screen.getByRole('status')).toHaveTextContent('Moved Min to position 3 of 4');
  });

  it('announces nothing when the move is blocked by a locked column', async () => {
    render(<Harness />);
    const user = await openAndFocusHandle('Category');

    await user.keyboard('{ArrowUp}');

    expect(screen.queryByRole('status')?.textContent ?? '').toBe('');
  });

  it('announces nothing when the column is already last', async () => {
    render(<Harness />);
    const user = await openAndFocusHandle('Min');

    await user.keyboard('{ArrowDown}');

    expect(screen.queryByRole('status')?.textContent ?? '').toBe('');
  });

  it('keeps one status region after several moves', async () => {
    render(<Harness />);
    const user = await openAndFocusHandle('Category');

    await user.keyboard('{ArrowDown}');
    screen.getByRole('button', { name: 'Reorder Category column' }).focus();
    await user.keyboard('{ArrowDown}');

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Moved Category to position 4 of 4');
  });

  it('takes the announcement text from the messages', async () => {
    const messages = {
      table: {
        columnMoved: ({
          name,
          position,
          total,
        }: {
          name: string;
          position: number;
          total: number;
        }) => `Déplacé ${name} en ${position} sur ${total}`,
      },
    };
    render(<Harness />, { wrapper: withMessages(messages) });
    const user = await openAndFocusHandle('Category');

    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('status')).toHaveTextContent('Déplacé Category en 3 sur 4');
  });

  it('has a default columnMoved message', () => {
    expect(defaultMessages.table.columnMoved({ name: 'Min', position: 2, total: 5 })).toBe(
      'Moved Min to position 2 of 5',
    );
  });
});
