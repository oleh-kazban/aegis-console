import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TableBulkActions } from './TableBulkActions';

describe('TableBulkActions', () => {
  it('wraps the bar and its actions instead of overflowing (R-BULK-1)', () => {
    render(
      <TableBulkActions selectedCount={2}>
        <button type="button">Delete</button>
      </TableBulkActions>,
    );
    const bar = screen.getByRole('region', { name: 'Table bulk actions' });
    expect(bar).toHaveClass('flex-wrap');
    expect(screen.getByText('Delete').parentElement).toHaveClass('flex-wrap');
  });

  it('announces the selected count in a polite live region (R-BULK-2)', () => {
    render(<TableBulkActions selectedCount={3} />);
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('3 items selected');
  });

  it('renders nothing when no row is selected', () => {
    const { container } = render(<TableBulkActions selectedCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});
