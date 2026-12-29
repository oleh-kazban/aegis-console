import { createRef } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Autosuggest } from './Autosuggest';

interface ModItem {
  id: string;
  name: string;
  subscribers: number;
}

const mockMods: ModItem[] = [
  { id: '1559212036', name: 'CF (Community Framework)', subscribers: 4500000 },
  { id: '1564026768', name: 'Community-Online-Tools', subscribers: 3200000 },
  { id: '2545327648', name: 'Expansion Core', subscribers: 1800000 },
];

describe('Autosuggest', () => {
  it('renders input with label and placeholder', () => {
    render(
      <Autosuggest
        label="Steam Workshop Mod"
        placeholder="Search mods by name..."
        value=""
        onChange={vi.fn()}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    expect(screen.getByLabelText('Steam Workshop Mod')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search mods by name...')).toBeInTheDocument();
  });

  it('opens popup listbox when query meets minChars threshold', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    const { rerender } = render(
      <Autosuggest
        label="Search"
        value=""
        onChange={handleChange}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('aria-expanded', 'false');

    await user.type(input, 'C');
    expect(handleChange).toHaveBeenCalledWith('C');

    rerender(
      <Autosuggest
        label="Search"
        value="C"
        onChange={handleChange}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /cf \(community framework\)/i })).toBeInTheDocument();
  });

  it('selects option on click and invokes onSelect callback', async () => {
    const user = userEvent.setup();
    const handleSelect = vi.fn();

    render(
      <Autosuggest
        label="Search"
        value="Expansion"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={handleSelect}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const input = screen.getByRole('combobox');
    await user.click(input);

    const option = screen.getByRole('option', { name: /expansion core/i });
    await user.click(option);

    expect(handleSelect).toHaveBeenCalledWith(mockMods[2]);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('supports keyboard navigation and selection via Enter', async () => {
    const user = userEvent.setup();
    const handleSelect = vi.fn();

    render(
      <Autosuggest
        label="Search"
        value="Comm"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={handleSelect}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const input = screen.getByRole('combobox');
    await user.click(input);

    // Navigate to second option
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');

    expect(handleSelect).toHaveBeenCalledWith(mockMods[1]);
  });

  it('clears query and closes dropdown when clear button is clicked', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    render(
      <Autosuggest
        label="Search"
        value="Query"
        onChange={handleChange}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const clearButton = screen.getByRole('button', { name: /clear search/i });
    expect(clearButton.className.split(/\s+/)).toContain('absolute');
    expect(clearButton.className.split(/\s+/)).not.toContain('relative');
    await user.click(clearButton);

    expect(handleChange).toHaveBeenCalledWith('');
  });

  it('displays loading state while searching', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        isLoading
        label="Search"
        value="Query"
        onChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('Searching...')).toBeInTheDocument();
  });

  it('displays empty state when no items match query', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        label="Search"
        value="NonexistentMod"
        emptyText="No matching workshop mods"
        onChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('No matching workshop mods')).toBeInTheDocument();
  });

  it('renders validation error and links aria-describedby', () => {
    render(
      <Autosuggest
        id="mod-search"
        label="Search"
        error="Mod is already added"
        value=""
        onChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'mod-search-error');
    expect(screen.getByText('Mod is already added')).toBeInTheDocument();
  });

  it('supports Escape key dismissal and ArrowUp navigation', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        label="Search"
        value="Expansion"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const input = screen.getByRole('combobox');
    await user.click(input);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    // Arrow up wraps to last item
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('option-2'));

    // Escape closes popup
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Arrow down when closed opens and selects first option
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('option-0'));
  });

  it('supports custom renderOption slot', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        label="Search"
        value="Mod"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
        renderOption={(item, isHighlighted) => (
          <span data-testid={`custom-${item.id}`}>
            {item.name} ({isHighlighted ? 'active' : 'idle'})
          </span>
        )}
      />,
    );

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByTestId('custom-1559212036')).toBeInTheDocument();
  });

  it('closes popup if component becomes disabled while open', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Autosuggest
        label="Search"
        value="Mod"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    rerender(
      <Autosuggest
        disabled
        label="Search"
        value="Mod"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('forwards React 19 ref directly to input element', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <Autosuggest
        ref={ref}
        label="Ref Search"
        value=""
        onChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    expect(ref.current).toBeInstanceOf(HTMLInputElement);
  });

  it('applies className to the input and containerClassName to the outer wrapper', () => {
    const { container } = render(
      <Autosuggest
        label="Class Test"
        value=""
        onChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        getOptionKey={item => (item as ModItem).id}
        getOptionLabel={item => (item as ModItem).name}
        className="custom-input-class"
        containerClassName="custom-container-class"
      />,
    );

    const input = screen.getByRole('combobox');
    expect(input).toHaveClass('custom-input-class');
    expect(container.firstChild).toHaveClass('custom-container-class');
  });

  it('renders option items as button elements with role="option" and type="button"', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        label="Search"
        value="Expansion"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={vi.fn()}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    await user.click(screen.getByRole('combobox'));
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(0);
    options.forEach(opt => {
      expect(opt.tagName.toLowerCase()).toBe('button');
      expect(opt).toHaveAttribute('type', 'button');
      expect(opt).toHaveAttribute('role', 'option');
    });
  });

  it('selects option on mousedown and closes popup', () => {
    const handleSelect = vi.fn();
    render(
      <Autosuggest
        label="Search"
        value="Expansion"
        onChange={vi.fn()}
        items={mockMods}
        onSelect={handleSelect}
        getOptionKey={item => item.id}
        getOptionLabel={item => item.name}
      />,
    );

    const input = screen.getByRole('combobox');
    fireEvent.click(input);

    const option = screen.getByRole('option', { name: /expansion core/i });
    fireEvent.mouseDown(option);

    expect(handleSelect).toHaveBeenCalledWith(mockMods[2]);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

// R-CMP-4 (docs-internal/product/ui-controls-and-data-display.md, TD-UI-033)
const classesOf = (el: Element): string[] => (el.getAttribute('class') ?? '').split(/\s+/);

const hasMinTarget = (el: Element): boolean => {
  const c = classesOf(el).map(x => x.replace(/!$/, ''));
  const fixed = (axis: string) => c.some(x => new RegExp(`^${axis}-(6|7|8|9|10|11|12)$`).test(x));
  return (
    (c.includes('min-h-6') && c.includes('min-w-6')) ||
    fixed('size') ||
    (fixed('h') && fixed('w')) ||
    c.some(x => /^after:-inset/.test(x))
  );
};

const baseProps = {
  label: 'Search',
  onChange: vi.fn(),
  items: mockMods,
  onSelect: vi.fn(),
  getOptionKey: (item: ModItem) => item.id,
  getOptionLabel: (item: ModItem) => item.name,
};

describe('Autosuggest (R-CMP-4)', () => {
  it('sets only the native disabled attribute, not aria-disabled, when disabled', () => {
    render(<Autosuggest {...baseProps} value="" disabled />);

    const input = screen.getByRole('combobox');
    expect(input).toBeDisabled();
    expect(input).not.toHaveAttribute('aria-disabled');
  });

  it('gives the clear button a 24px target and a visible focus style', () => {
    render(<Autosuggest {...baseProps} value="Query" />);

    const clear = screen.getByRole('button', { name: 'Clear search' });
    expect(hasMinTarget(clear)).toBe(true);
    expect(classesOf(clear)).toContain('focus-visible:focus-ring');
    expect(classesOf(clear)).not.toContain('focus:outline-none');
  });

  it('uses the English defaults for placeholder, loading text and clear label', async () => {
    const user = userEvent.setup();
    render(<Autosuggest {...baseProps} items={[]} isLoading value="Query" />);

    expect(screen.getByPlaceholderText('Search...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('Searching...')).toBeInTheDocument();
  });

  it('shows the loadingText prop while loading', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        {...baseProps}
        items={[]}
        isLoading
        loadingText="Looking up mods..."
        value="Q"
      />,
    );

    await user.click(screen.getByRole('combobox'));

    expect(screen.getByText('Looking up mods...')).toBeInTheDocument();
    expect(screen.queryByText('Searching...')).not.toBeInTheDocument();
  });

  it('names the clear button with the clearLabel prop', () => {
    render(<Autosuggest {...baseProps} value="Query" clearLabel="Reset query" />);

    expect(screen.getByRole('button', { name: 'Reset query' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  it('highlights an option with aria-activedescendant, not aria-selected', async () => {
    const user = userEvent.setup();
    render(<Autosuggest {...baseProps} value="Comm" />);

    const input = screen.getByRole('combobox');
    await user.click(input);
    await user.keyboard('{ArrowDown}');

    const activeId = input.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    const active = activeId ? document.getElementById(activeId) : null;
    expect(active).toBe(screen.getAllByRole('option')[0]);
    screen.getAllByRole('option').forEach(option => {
      expect(option).not.toHaveAttribute('aria-selected', 'true');
    });
  });

  it('selects once on a mouse click', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Autosuggest {...baseProps} onSelect={onSelect} value="Expansion" />);

    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByRole('option', { name: /expansion core/i }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(mockMods[2]);
  });

  it('selects on keyboard or assistive-technology activation (click without mouse down)', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Autosuggest {...baseProps} onSelect={onSelect} value="Expansion" />);

    await user.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: /expansion core/i }));

    expect(onSelect).toHaveBeenCalledWith(mockMods[2]);
  });
});
