import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { UiMessagesProvider } from '../messages';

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

  // R-LNG-6 (docs-internal/product/translations.md): kit text comes from the dictionary; a prop still wins.
  it('takes the count and clear label from the messages provider', () => {
    render(
      <UiMessagesProvider
        messages={{
          table: {
            selected: ({ count }: { count: number }) => `Вибрано: ${count}`,
            clearSelection: 'Скасувати вибір',
          },
        }}
      >
        <TableBulkActions selectedCount={1} onClearSelection={vi.fn()} />
      </UiMessagesProvider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Вибрано: 1');
    expect(screen.getByRole('button', { name: 'Скасувати вибір' })).toBeInTheDocument();
  });

  it('keeps clearLabel over the messages provider', () => {
    render(
      <UiMessagesProvider messages={{ table: { clearSelection: 'Скасувати вибір' } }}>
        <TableBulkActions selectedCount={1} onClearSelection={vi.fn()} clearLabel="Deselect" />
      </UiMessagesProvider>,
    );

    expect(screen.getByRole('button', { name: 'Deselect' })).toBeInTheDocument();
  });

  it('uses the singular English default for one item', () => {
    render(<TableBulkActions selectedCount={1} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 item selected');
  });
});
