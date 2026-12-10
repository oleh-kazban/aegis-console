import { createRef } from 'react';

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableEmpty,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from './Table';
import { TableBulkActions } from './TableBulkActions';

describe('Table', () => {
  it('keeps absolutely positioned cell content inside its scroll region', () => {
    render(
      <Table aria-label="Mods">
        <TableBody>
          <TableRow>
            <TableCell>
              <span className="sr-only">Enabled</span>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    // Without a positioned scroll region, hidden inputs escape it and widen the page on phones.
    expect(screen.getByRole('region', { name: 'Mods' })).toHaveClass('relative', 'overflow-x-auto');
  });

  it('renders semantic table structure with caption, header, body, and footer', () => {
    render(
      <Table>
        <TableCaption>Server list</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Server Name</TableHead>
            <TableHead align="right">Players</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>EU-01 Chernarus</TableCell>
            <TableCell align="right">42/60</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell align="right">42</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Server list')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Server Name' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'EU-01 Chernarus' })).toBeInTheDocument();
  });

  it('applies density scaling to table head and cells', () => {
    const { rerender } = render(
      <Table density="comfortable">
        <TableHeader>
          <TableRow>
            <TableHead>Col</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Val</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    let head = screen.getByRole('columnheader');
    let cell = screen.getByRole('cell');
    expect(head).toHaveClass('py-3');
    expect(cell).toHaveClass('py-3');

    rerender(
      <Table density="compact">
        <TableHeader>
          <TableRow>
            <TableHead>Col</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Val</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    head = screen.getByRole('columnheader');
    cell = screen.getByRole('cell');
    expect(head).toHaveClass('py-2');
    expect(cell).toHaveClass('py-2');
  });

  it('styles a selected row without aria-selected', () => {
    render(
      <Table>
        <TableBody>
          <TableRow isSelected>
            <TableCell>Selected Row</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    const row = screen.getByRole('row');
    expect(row).not.toHaveAttribute('aria-selected');
    expect(row).toHaveClass('bg-[var(--color-primary)]/5');
  });

  it('supports column sorting states (asc, desc) and click handler', async () => {
    const user = userEvent.setup();
    const handleSort = vi.fn();

    const { rerender } = render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="asc" onSort={handleSort}>
              Sortable Col
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    const head = screen.getByRole('columnheader');
    expect(head).toHaveAttribute('aria-sort', 'ascending');

    await user.click(within(head).getByRole('button'));
    expect(handleSort).toHaveBeenCalledTimes(1);

    rerender(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="desc" onSort={handleSort}>
              Sortable Col
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    expect(screen.getByRole('columnheader')).toHaveAttribute('aria-sort', 'descending');
  });

  it('supports keyboard sorting via a button in the header, with no tabIndex or role on the th', async () => {
    const user = userEvent.setup();
    const handleSort = vi.fn();

    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="asc" onSort={handleSort}>
              Sortable Col
            </TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    const head = screen.getByRole('columnheader', { name: /Sortable Col/i });
    expect(head).not.toHaveAttribute('tabindex');
    expect(head).not.toHaveAttribute('role');

    const button = within(head).getByRole('button');
    button.focus();
    expect(button).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(handleSort).toHaveBeenCalledTimes(1);

    await user.keyboard(' ');
    expect(handleSort).toHaveBeenCalledTimes(2);
  });

  it('renders alignment classes correctly', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead align="center">Center</TableHead>
            <TableHead align="right">Right</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell align="center">C</TableCell>
            <TableCell align="right">R</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    expect(screen.getByRole('columnheader', { name: 'Center' })).toHaveClass('text-center');
    expect(screen.getByRole('columnheader', { name: 'Right' })).toHaveClass('text-right');
    expect(screen.getByRole('cell', { name: 'C' })).toHaveClass('text-center');
    expect(screen.getByRole('cell', { name: 'R' })).toHaveClass('text-right');
  });

  it('renders TableEmpty placeholder across colSpan with message and action', () => {
    render(
      <Table>
        <TableBody>
          <TableEmpty
            colSpan={5}
            title="Empty Table Title"
            description="Empty Table Description"
            action={<button type="button">Action Button</button>}
          />
        </TableBody>
      </Table>,
    );

    expect(screen.getByText('Empty Table Title')).toBeInTheDocument();
    expect(screen.getByText('Empty Table Description')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Action Button' })).toBeInTheDocument();
    expect(screen.getByRole('cell')).toHaveAttribute('colspan', '5');
  });

  it('renders the TableEmpty icon in a decorative wrapper and a default title (R-BLK-8)', () => {
    const { rerender } = render(
      <Table>
        <TableBody>
          <TableEmpty colSpan={3} icon={<span>EMPTY-ICON</span>} />
        </TableBody>
      </Table>,
    );

    expect(screen.getByText('No records found')).toBeInTheDocument();
    expect(screen.getByText('EMPTY-ICON').parentElement).toHaveAttribute('aria-hidden', 'true');

    rerender(
      <Table>
        <TableBody>
          <TableEmpty colSpan={3} title={null} description="Only a description" />
        </TableBody>
      </Table>,
    );
    expect(screen.getByText('Only a description')).toBeInTheDocument();
  });

  it('forwards ref to table and containerRef to outer div', () => {
    const tableRef = createRef<HTMLTableElement>();
    const containerRef = createRef<HTMLDivElement>();

    render(<Table ref={tableRef} containerRef={containerRef} />);

    expect(tableRef.current).toBeInstanceOf(HTMLTableElement);
    expect(containerRef.current).toBeInstanceOf(HTMLDivElement);
  });

  it('supports embedded variant without rounded corners or shadow', () => {
    const containerRef = createRef<HTMLDivElement>();

    const { rerender } = render(<Table variant="standalone" containerRef={containerRef} />);
    expect(containerRef.current).toHaveClass('shadow-[var(--shadow-card)]');
    expect(containerRef.current).toHaveClass('rounded-xl');

    rerender(<Table variant="embedded" containerRef={containerRef} />);

    expect(containerRef.current).toHaveClass('border-y');
    expect(containerRef.current).not.toHaveClass('rounded-xl');
    expect(containerRef.current).not.toHaveClass('shadow-[var(--shadow-card)]');
  });

  it('handles aria-sort="none" for unsorted sortable columns and omits aria-sort for non-sortable columns', () => {
    const handleSort = vi.fn();
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead sortDirection="none" onSort={handleSort}>
              Unsorted Column
            </TableHead>
            <TableHead onSort={handleSort}>Sortable Without Direction</TableHead>
            <TableHead>Non-Sortable Column</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    const unsortedCol = screen.getByRole('columnheader', { name: /Unsorted Column/i });
    expect(unsortedCol).toHaveAttribute('aria-sort', 'none');

    const sortableWithoutDir = screen.getByRole('columnheader', {
      name: /Sortable Without Direction/i,
    });
    expect(sortableWithoutDir).toHaveAttribute('aria-sort', 'none');

    const nonSortableCol = screen.getByRole('columnheader', { name: /Non-Sortable Column/i });
    expect(nonSortableCol).not.toHaveAttribute('aria-sort');
  });

  it('configures scrollable table region with role and default or custom accessible name', () => {
    const { rerender } = render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>Data</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    let region = screen.getByRole('region', { name: 'Scrollable table' });
    expect(region).toBeInTheDocument();
    expect(within(region).getByRole('table')).not.toHaveAttribute('aria-label');

    rerender(
      <Table aria-label="Server activity table">
        <TableBody>
          <TableRow>
            <TableCell>Data</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    region = screen.getByRole('region', { name: 'Server activity table' });
    expect(region).toBeInTheDocument();
    expect(within(region).getByRole('table')).not.toHaveAttribute('aria-label');
  });
});

describe('TableBulkActions', () => {
  it('does not render when selectedCount is 0 or negative', () => {
    const { container } = render(<TableBulkActions selectedCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders selected count and action buttons when selectedCount > 0', () => {
    render(
      <TableBulkActions selectedCount={3}>
        <button type="button">Bulk Action</button>
      </TableBulkActions>,
    );

    expect(screen.getByRole('region', { name: 'Table bulk actions' })).toBeInTheDocument();
    expect(screen.getByText('3 items selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bulk Action' })).toBeInTheDocument();
  });

  it('invokes onClearSelection callback when clear button is clicked', async () => {
    const user = userEvent.setup();
    const handleClear = vi.fn();

    render(
      <TableBulkActions
        selectedCount={1}
        onClearSelection={handleClear}
        clearLabel="Deselect All"
      />,
    );

    const clearBtn = screen.getByRole('button', { name: 'Deselect All' });
    await user.click(clearBtn);

    expect(handleClear).toHaveBeenCalledTimes(1);
  });

  describe('accessibility (R-TABLE)', () => {
    function renderSortable(onKeyDown?: () => void) {
      const onSort = vi.fn();
      render(
        <Table aria-label="Servers">
          <TableHeader>
            <TableRow>
              <TableHead sortDirection="asc" onSort={onSort} onKeyDown={onKeyDown}>
                Name
              </TableHead>
            </TableRow>
          </TableHeader>
        </Table>,
      );
      return onSort;
    }

    it('makes the scroll region keyboard focusable (R-TABLE-1)', () => {
      render(<Table aria-label="Servers" />);
      expect(screen.getByRole('region', { name: 'Servers' })).toHaveAttribute('tabindex', '0');
    });

    it('puts a consumer aria-label only on the scroll region (R-TABLE-2)', () => {
      render(<Table aria-label="Servers" />);
      expect(screen.getByRole('table')).not.toHaveAttribute('aria-label');
      expect(screen.getAllByLabelText('Servers')).toHaveLength(1);
    });

    it('renders a button inside a sortable header and keeps aria-sort on the th (R-TABLE-3)', () => {
      renderSortable();
      const th = screen.getByRole('columnheader');
      expect(th).toHaveAttribute('aria-sort', 'ascending');
      expect(th).not.toHaveAttribute('tabindex');
      expect(within(th).getByRole('button', { name: /Name/ })).toBeInTheDocument();
    });

    it('sorts on Enter and Space pressed on the header button (R-TABLE-3)', async () => {
      const user = userEvent.setup();
      const onSort = renderSortable();
      within(screen.getByRole('columnheader')).getByRole('button').focus();
      await user.keyboard('{Enter}');
      await user.keyboard(' ');
      expect(onSort).toHaveBeenCalledTimes(2);
    });

    it('still sorts when a consumer passes its own onKeyDown (R-TABLE-3)', async () => {
      const user = userEvent.setup();
      const onSort = renderSortable(vi.fn());
      within(screen.getByRole('columnheader')).getByRole('button').focus();
      await user.keyboard('{Enter}');
      expect(onSort).toHaveBeenCalledTimes(1);
    });

    it('does not set aria-selected on selected rows but keeps the selected style (R-TABLE-4)', () => {
      render(
        <Table>
          <TableBody>
            <TableRow isSelected data-testid="row">
              <TableCell>A</TableCell>
            </TableRow>
          </TableBody>
        </Table>,
      );
      const row = screen.getByTestId('row');
      expect(row).not.toHaveAttribute('aria-selected');
      expect(row.className).toContain('bg-[var(--color-primary)]/5');
    });
  });
});
