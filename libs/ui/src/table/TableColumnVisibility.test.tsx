import { createRef } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { UiMessagesProvider } from '../messages';

import { type TableColumnItem } from './Table.types';
import { TableColumnVisibility } from './TableColumnVisibility';

const mockColumns: TableColumnItem[] = [
  { id: 'name', label: 'Item Name', isVisible: true, canHide: false },
  { id: 'category', label: 'Category', isVisible: true },
  { id: 'nominal', label: 'Nominal', isVisible: true },
  { id: 'min', label: 'Min', isVisible: false },
  { id: 'lifetime', label: 'Lifetime', isVisible: false },
];

describe('TableColumnVisibility', () => {
  it('renders trigger button with label and hidden count indicator', () => {
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    const button = screen.getByRole('button', { name: /columns/i });
    expect(button).toBeInTheDocument();
    // 2 columns are hidden in mockColumns
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByLabelText('2 columns hidden')).toBeInTheDocument();
  });

  it('does not render hidden count pill when all columns are visible', () => {
    const allVisible = mockColumns.map(col => ({ ...col, isVisible: true }));
    render(<TableColumnVisibility columns={allVisible} onColumnVisibilityChange={vi.fn()} />);

    expect(screen.queryByLabelText(/columns hidden/i)).not.toBeInTheDocument();
  });

  it('opens column visibility popover on click and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    const button = screen.getByRole('button', { name: /columns/i });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    const dialog = screen.getByRole('dialog', { name: 'Toggle column visibility' });
    expect(dialog).toBeInTheDocument();

    // Verify list of columns rendered
    expect(screen.getByLabelText('Item Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toBeInTheDocument();
    expect(screen.getByLabelText('Min')).toBeInTheDocument();

    // Press Escape to close
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders dialog panel with shadow-[var(--shadow-dropdown)], tabIndex -1, and focuses search input on open', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const dialog = screen.getByRole('dialog', { name: 'Toggle column visibility' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveClass('shadow-[var(--shadow-dropdown)]');
    expect(dialog).toHaveAttribute('tabindex', '-1');

    const searchInput = screen.getByPlaceholderText('Find a column...');
    expect(searchInput).toHaveFocus();
  });

  it('disables checkbox and displays lock icon for non-hideable columns', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const nameCheckbox = screen.getByLabelText('Item Name');
    expect(nameCheckbox).toBeDisabled();
    expect(screen.getByTitle('Locked column')).toBeInTheDocument();

    const categoryCheckbox = screen.getByLabelText('Category');
    expect(categoryCheckbox).not.toBeDisabled();
  });

  it('invokes onColumnVisibilityChange callback when column checkbox is toggled', async () => {
    const user = userEvent.setup();
    const handleToggle = vi.fn();

    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={handleToggle} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const categoryCheckbox = screen.getByLabelText('Category');
    expect(categoryCheckbox).toBeChecked();

    await user.click(categoryCheckbox);
    expect(handleToggle).toHaveBeenCalledWith('category', false);

    const minCheckbox = screen.getByLabelText('Min');
    expect(minCheckbox).not.toBeChecked();

    await user.click(minCheckbox);
    expect(handleToggle).toHaveBeenCalledWith('min', true);
  });

  it('filters column list based on search query and supports clearing', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const searchInput = screen.getByPlaceholderText('Find a column...');
    await user.type(searchInput, 'nom');

    expect(screen.getByLabelText('Nominal')).toBeInTheDocument();
    expect(screen.queryByLabelText('Item Name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument();

    // Clear search
    const clearButton = screen.getByRole('button', { name: 'Clear column search' });
    await user.click(clearButton);

    expect(screen.getByLabelText('Item Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toBeInTheDocument();
  });

  it('displays "No columns found" message when search yields no matches', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const searchInput = screen.getByPlaceholderText('Find a column...');
    await user.type(searchInput, 'NonExistentColumn');

    expect(screen.getByText('No columns found')).toBeInTheDocument();
  });

  it('invokes onShowAll callback or toggles all hidden hideable columns', async () => {
    const user = userEvent.setup();
    const handleToggle = vi.fn();
    const handleShowAll = vi.fn();

    const { rerender } = render(
      <TableColumnVisibility
        columns={mockColumns}
        onColumnVisibilityChange={handleToggle}
        onShowAll={handleShowAll}
      />,
    );

    await user.click(screen.getByRole('button', { name: /columns/i }));
    await user.click(screen.getByRole('button', { name: 'Show all' }));

    expect(handleShowAll).toHaveBeenCalledTimes(1);

    // Test default internal show all behavior when onShowAll is not supplied
    rerender(
      <TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={handleToggle} />,
    );

    await user.click(screen.getByRole('button', { name: 'Show all' }));
    // min and lifetime were hidden and canHide !== false
    expect(handleToggle).toHaveBeenCalledWith('min', true);
    expect(handleToggle).toHaveBeenCalledWith('lifetime', true);
  });

  it('invokes onReset callback when Reset to default button is clicked', async () => {
    const user = userEvent.setup();
    const handleReset = vi.fn();

    render(
      <TableColumnVisibility
        columns={mockColumns}
        onColumnVisibilityChange={vi.fn()}
        onReset={handleReset}
      />,
    );

    await user.click(screen.getByRole('button', { name: /columns/i }));
    await user.click(screen.getByRole('button', { name: 'Reset to default' }));

    expect(handleReset).toHaveBeenCalledTimes(1);
  });

  it('renders popover header with title, subtitle, and visible column count', async () => {
    const user = userEvent.setup();

    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    expect(screen.getByText('Visible columns')).toBeInTheDocument();
    expect(screen.getByText('Choose what appears in your table.')).toBeInTheDocument();
    // 3 of 5 visible in mockColumns
    expect(screen.getByText('3 of 5')).toBeInTheDocument();
  });

  it('forwards ref to button element and supports disabled state', () => {
    const buttonRef = createRef<HTMLButtonElement>();

    render(
      <TableColumnVisibility
        ref={buttonRef}
        columns={mockColumns}
        onColumnVisibilityChange={vi.fn()}
        disabled
      />,
    );

    expect(buttonRef.current).toBeInstanceOf(HTMLButtonElement);
    expect(buttonRef.current).toBeDisabled();
  });

  it('does not render reorder grip buttons when onColumnsReorder is not provided', async () => {
    const user = userEvent.setup();
    render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /columns/i }));

    expect(screen.queryByLabelText(/reorder.*column/i)).not.toBeInTheDocument();
  });

  it('renders reorder grip buttons and handles keyboard reordering', async () => {
    const user = userEvent.setup();
    const handleReorder = vi.fn();

    render(
      <TableColumnVisibility
        columns={mockColumns}
        onColumnVisibilityChange={vi.fn()}
        onColumnsReorder={handleReorder}
      />,
    );

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const categoryGrip = screen.getByRole('button', { name: 'Reorder Category column' });
    expect(categoryGrip).toBeInTheDocument();

    // Reorder Category downwards
    categoryGrip.focus();
    await user.keyboard('{ArrowDown}');

    expect(handleReorder).toHaveBeenCalledTimes(1);
    const reordered = handleReorder.mock.calls[0][0] as TableColumnItem[];
    // Category (originally index 1) moved to index 2 (after Nominal)
    expect(reordered[1].id).toBe('nominal');
    expect(reordered[2].id).toBe('category');
  });

  it('handles drag and drop reordering', async () => {
    const user = userEvent.setup();
    const handleReorder = vi.fn();

    render(
      <TableColumnVisibility
        columns={mockColumns}
        onColumnVisibilityChange={vi.fn()}
        onColumnsReorder={handleReorder}
      />,
    );

    await user.click(screen.getByRole('button', { name: /columns/i }));

    const categoryGrip = screen.getByRole('button', { name: 'Reorder Category column' });
    const categoryRow = categoryGrip.closest('[draggable="true"]') as HTMLElement;
    expect(categoryRow).toBeInTheDocument();

    const nominalGrip = screen.getByRole('button', { name: 'Reorder Nominal column' });
    const nominalRow = nominalGrip.closest('[draggable="true"]') as HTMLElement;

    // Simulate drag start, dragover, and drop using fireEvent
    fireEvent.dragStart(categoryRow, {
      dataTransfer: {
        setData: vi.fn(),
        effectAllowed: 'move',
        dropEffect: 'move',
      },
    });

    fireEvent.dragOver(nominalRow, {
      clientY: 100,
      currentTarget: {
        getBoundingClientRect: () => ({ top: 80, height: 40 }),
      },
      dataTransfer: {
        dropEffect: 'move',
      },
    });

    fireEvent.drop(nominalRow);

    expect(handleReorder).toHaveBeenCalledTimes(1);
    const reordered = handleReorder.mock.calls[0][0] as TableColumnItem[];
    expect(reordered[1].id).toBe('nominal');
    expect(reordered[2].id).toBe('category');
  });

  describe('accessibility (R-COLS)', () => {
    it('moves focus to the search field when the menu opens (R-COLS-1)', async () => {
      const user = userEvent.setup();
      render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: /columns/i }));
      expect(screen.getByPlaceholderText('Find a column...')).toHaveFocus();
    });

    it('never hides the popup with visibility, which blocks focus in a browser (R-COLS-1)', async () => {
      const user = userEvent.setup();
      render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: /columns/i }));
      expect(screen.getByRole('dialog').style.visibility).toBe('');
    });

    it('returns focus to the trigger on Escape (R-COLS-1)', async () => {
      const user = userEvent.setup();
      render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);
      const trigger = screen.getByRole('button', { name: /columns/i });
      await user.click(trigger);
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    });

    it('gives the search field an accessible name (R-COLS-2)', async () => {
      const user = userEvent.setup();
      render(<TableColumnVisibility columns={mockColumns} onColumnVisibilityChange={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: /columns/i }));
      expect(screen.getByRole('textbox', { name: /column/i })).toBe(
        screen.getByPlaceholderText('Find a column...'),
      );
    });
  });
});

// R-LNG-6 (docs-internal/product/translations.md): kit text comes from the dictionary; a prop still wins.
describe('TableColumnVisibility messages', () => {
  const UK_TABLE = {
    table: {
      columns: 'Стовпці',
      columnsTitle: 'Видимі стовпці',
      columnsSubtitle: 'Виберіть, що показувати.',
      columnsSearchPlaceholder: 'Знайти стовпець...',
      columnsVisible: ({ visible, total }: { visible: number; total: number }) =>
        `${visible} з ${total}`,
      noColumns: 'Стовпців не знайдено',
      showAll: 'Показати всі',
      resetColumns: 'Скинути',
      reorderHint: ({ label }: { label: string }) => `Перетягніть ${label}`,
    },
  };

  it('takes every text from the messages provider when no prop is passed', async () => {
    const user = userEvent.setup();
    render(
      <UiMessagesProvider messages={UK_TABLE}>
        <TableColumnVisibility
          columns={mockColumns}
          onColumnVisibilityChange={vi.fn()}
          onColumnsReorder={vi.fn()}
          onReset={vi.fn()}
        />
      </UiMessagesProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Стовпці/ }));

    expect(screen.getByText('Видимі стовпці')).toBeInTheDocument();
    expect(screen.getByText('Виберіть, що показувати.')).toBeInTheDocument();
    expect(screen.getByText('3 з 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показати всі' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Скинути' })).toBeInTheDocument();
    expect(screen.getByTitle('Перетягніть Category')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Знайти стовпець...'), 'zzz');
    expect(screen.getByText('Стовпців не знайдено')).toBeInTheDocument();
  });

  it('keeps the text props over the messages provider', async () => {
    const user = userEvent.setup();
    render(
      <UiMessagesProvider messages={UK_TABLE}>
        <TableColumnVisibility
          columns={mockColumns}
          onColumnVisibilityChange={vi.fn()}
          triggerLabel="Fields"
          title="Shown fields"
          subtitle="Pick fields."
          searchPlaceholder="Find a field..."
        />
      </UiMessagesProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Fields/ }));

    expect(screen.getByText('Shown fields')).toBeInTheDocument();
    expect(screen.getByText('Pick fields.')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Find a field...')).toBeInTheDocument();
  });
});
