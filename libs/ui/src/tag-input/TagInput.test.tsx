import { createRef, useState } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TagInput } from './TagInput';

describe('TagInput', () => {
  it('renders with initial tags and placeholder', () => {
    render(
      <TagInput
        label="Tags"
        placeholder="Add tag..."
        value={['military', 'weapons']}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText('Tags')).toBeInTheDocument();
    expect(screen.getByText('military')).toBeInTheDocument();
    expect(screen.getByText('weapons')).toBeInTheDocument();
  });

  it('renders placeholder when value is empty', () => {
    render(<TagInput placeholder="Add tag..." value={[]} onChange={vi.fn()} />);

    expect(screen.getByPlaceholderText('Add tag...')).toBeInTheDocument();
  });

  it('adds a new tag when Enter or comma is pressed', () => {
    const onChange = vi.fn();
    render(<TagInput value={['first']} onChange={onChange} />);

    const input = screen.getByRole('combobox');

    // Type new tag and press Enter
    fireEvent.change(input, { target: { value: 'second' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith(['first', 'second']);

    // Type with comma
    onChange.mockClear();
    fireEvent.change(input, { target: { value: 'third' } });
    fireEvent.keyDown(input, { key: ',' });

    expect(onChange).toHaveBeenCalledWith(['first', 'third']);
  });

  it('prevents duplicate tags and displays error', () => {
    const onChange = vi.fn();
    render(<TagInput value={['military']} onChange={onChange} />);

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'military' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Tag already added')).toBeInTheDocument();
  });

  it('keeps the input rendered, read-only and not disabled when maxTags is reached', () => {
    const onChange = vi.fn();
    render(<TagInput label="Tags" value={['one', 'two']} maxTags={2} onChange={onChange} />);

    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('readonly');
    expect(input).toBeEnabled();
    expect(input).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Tags')).toBe(input);
  });

  it('keeps focus on the input after reaching maxTags and accepts no more text', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState<string[]>([]);
      return <TagInput value={value} maxTags={1} onChange={setValue} />;
    }
    render(<Harness />);

    const input = screen.getByRole('combobox');
    await user.type(input, 'one{Enter}');

    expect(screen.getByText('one')).toBeInTheDocument();
    expect(input).toHaveFocus();

    await user.keyboard('two');
    expect(input).toHaveValue('');
    expect(screen.queryByText('two')).not.toBeInTheDocument();
  });

  it('keeps the input enabled below maxTags', () => {
    render(<TagInput value={['one']} maxTags={2} onChange={vi.fn()} />);

    expect(screen.getByRole('combobox')).toBeEnabled();
  });

  it('removes tag on tag remove button click', () => {
    const onChange = vi.fn();
    render(<TagInput value={['alpha', 'beta']} onChange={onChange} />);

    const removeBetaButton = screen.getByRole('button', { name: 'Remove beta' });
    fireEvent.click(removeBetaButton);

    expect(onChange).toHaveBeenCalledWith(['alpha']);
  });

  it('removes last tag on Backspace when input is empty', () => {
    const onChange = vi.fn();
    render(<TagInput value={['first', 'second']} onChange={onChange} />);

    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'Backspace' });

    expect(onChange).toHaveBeenCalledWith(['first']);
  });

  it('does not remove tag on Backspace if input has text', () => {
    const onChange = vi.fn();
    render(<TagInput value={['first', 'second']} onChange={onChange} />);

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'typing' } });
    fireEvent.keyDown(input, { key: 'Backspace' });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('supports autocomplete suggestions and keyboard selection', () => {
    const onChange = vi.fn();
    render(
      <TagInput value={[]} suggestions={['military', 'police', 'hunting']} onChange={onChange} />,
    );

    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'pol' } });

    // Suggestion dropdown should render
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'police' })).toBeInTheDocument();

    // Select with ArrowDown + Enter
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith(['police']);
  });

  it('validates tags with custom validateTag function', () => {
    const onChange = vi.fn();
    render(
      <TagInput
        value={[]}
        onChange={onChange}
        validateTag={tag => (tag.startsWith('tier_') ? true : 'Must start with tier_')}
      />,
    );

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'invalid' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Must start with tier_')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'tier_1' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith(['tier_1']);
  });

  it('handles disabled state correctly', () => {
    const onChange = vi.fn();
    render(<TagInput value={['locked']} disabled onChange={onChange} />);

    const input = screen.getByRole('combobox');
    expect(input).toBeDisabled();

    // Remove buttons should not be present
    expect(screen.queryByRole('button', { name: 'Remove locked' })).not.toBeInTheDocument();
  });

  it('forwards native input ref correctly', () => {
    const ref = createRef<HTMLInputElement>();
    render(<TagInput ref={ref} value={[]} onChange={vi.fn()} />);

    expect(ref.current).toBeInstanceOf(HTMLInputElement);
  });

  it('supports functional callback ref for input', () => {
    const refCallback = vi.fn();
    render(<TagInput ref={refCallback} value={[]} onChange={vi.fn()} />);

    expect(refCallback).toHaveBeenCalledWith(expect.any(HTMLInputElement));
  });

  it('does not commit tag on blur by default when addOnBlur is false', () => {
    const onChange = vi.fn();
    render(<TagInput value={[]} onChange={onChange} />);

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'blurred_tag' } });
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
  });

  it('commits tag on blur when addOnBlur is true', () => {
    const onChange = vi.fn();
    render(<TagInput value={[]} onChange={onChange} addOnBlur />);

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'blurred_tag' } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith(['blurred_tag']);
  });

  it('renders suggestions popup when typing and commits selected suggestion', () => {
    const onChange = vi.fn();
    const suggestions = ['chergo', 'chernarus', 'livonia'];

    render(<TagInput value={[]} suggestions={suggestions} onChange={onChange} />);

    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'chern' } });

    const suggestionOption = screen.getByRole('option', { name: 'chernarus' });
    expect(suggestionOption).toBeInTheDocument();

    fireEvent.mouseDown(suggestionOption);
    expect(onChange).toHaveBeenCalledWith(['chernarus']);
  });

  it('retains input focus and does NOT invoke onChange via addOnBlur on Escape with existing tags and draft text', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TagInput
        value={['military', 'weapons']}
        suggestions={['police', 'hunting']}
        addOnBlur
        onChange={onChange}
      />,
    );

    const input = screen.getByRole('combobox');
    await user.type(input, 'pol');

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'police' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(input).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('pol');
  });

  it('manages combobox ARIA attributes based on open/closed state', async () => {
    const user = userEvent.setup();
    render(
      <TagInput
        id="tag-combobox"
        value={[]}
        suggestions={['military', 'police']}
        onChange={vi.fn()}
      />,
    );

    const combobox = screen.getByRole('combobox');
    expect(combobox).toHaveAttribute('aria-autocomplete', 'list');
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
    expect(combobox).not.toHaveAttribute('aria-controls');
    expect(combobox).not.toHaveAttribute('aria-activedescendant');

    await user.type(combobox, 'pol');
    expect(combobox).toHaveAttribute('aria-expanded', 'true');
    expect(combobox).toHaveAttribute('aria-controls', 'tag-combobox-listbox');
    expect(combobox).not.toHaveAttribute('aria-activedescendant');

    await user.keyboard('{ArrowDown}');
    expect(combobox).toHaveAttribute('aria-activedescendant', 'tag-combobox-listbox-option-0');
  });

  it('skips disabled suggestions on ArrowDown navigation and prevents Enter from committing them', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const suggestions = [
      { value: 'opt1', label: 'Option 1' },
      { value: 'opt2', label: 'Option 2', disabled: true },
      { value: 'opt3', label: 'Option 3' },
    ];

    render(
      <TagInput id="disabled-test" value={[]} suggestions={suggestions} onChange={onChange} />,
    );

    const combobox = screen.getByRole('combobox');
    await user.type(combobox, 'opt');

    // ArrowDown moves to index 0 (opt1)
    await user.keyboard('{ArrowDown}');
    expect(combobox).toHaveAttribute('aria-activedescendant', 'disabled-test-listbox-option-0');

    // Next ArrowDown skips disabled index 1 (opt2), lands on index 2 (opt3)
    await user.keyboard('{ArrowDown}');
    expect(combobox).toHaveAttribute('aria-activedescendant', 'disabled-test-listbox-option-2');

    // ArrowUp skips disabled index 1 (opt2), lands back on index 0 (opt1)
    await user.keyboard('{ArrowUp}');
    expect(combobox).toHaveAttribute('aria-activedescendant', 'disabled-test-listbox-option-0');

    // Verify disabled option element
    const disabledOption = screen.getByRole('option', { name: 'Option 2' });
    expect(disabledOption).toBeDisabled();
    fireEvent.mouseDown(disabledOption);
    expect(onChange).not.toHaveBeenCalled();

    // Enter commits currently highlighted enabled option (opt1), never opt2
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(['opt1']);
  });

  it('applies containerClassName to the container wrapper', () => {
    const { container } = render(
      <TagInput value={[]} onChange={vi.fn()} containerClassName="taginput-custom-container" />,
    );

    expect(container.firstChild).toHaveClass('taginput-custom-container');
  });
});

// R-CMP-2 (docs-internal/product/ui-controls-and-data-display.md, TD-UI-031)
const labelledSuggestions = [
  { value: 'hunting', label: 'Hunting' },
  { value: 'police', label: 'Police' },
];

function ControlledTagInput({ name }: { name?: string }) {
  const [value, setValue] = useState<string[]>([]);
  return (
    <TagInput name={name} value={value} onChange={setValue} suggestions={labelledSuggestions} />
  );
}

describe('TagInput behavior (R-CMP-2)', () => {
  it('removes the listbox from the DOM when Escape closes the popup', async () => {
    const user = userEvent.setup();
    render(<TagInput value={[]} suggestions={['police', 'hunting']} onChange={vi.fn()} />);

    const input = screen.getByRole('combobox');
    await user.type(input, 'pol');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveFocus();
  });

  it('shows the suggestion label in the chip when label and value differ', async () => {
    const user = userEvent.setup();
    render(<ControlledTagInput />);

    await user.type(screen.getByRole('combobox'), 'hun');
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Hunting' }));

    expect(screen.getByRole('button', { name: 'Remove Hunting' })).toBeInTheDocument();
    expect(screen.queryByText('hunting')).not.toBeInTheDocument();
  });

  it('keeps the suggestion value in onChange when the label differs', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TagInput value={[]} suggestions={labelledSuggestions} onChange={onChange} />);

    await user.type(screen.getByRole('combobox'), 'hun');
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Hunting' }));

    expect(onChange).toHaveBeenCalledWith(['hunting']);
  });

  it('focuses the input when the empty area of the field is clicked', async () => {
    const user = userEvent.setup();
    render(<TagInput value={['alpha']} onChange={vi.fn()} />);

    const input = screen.getByRole('combobox');
    const field = input.parentElement;
    if (!field) throw new Error('input has no field wrapper');
    await user.click(field);

    expect(input).toHaveFocus();
  });

  it('renders one hidden input per tag when name is provided', () => {
    const { container } = render(
      <TagInput name="labels" value={['alpha', 'beta']} onChange={vi.fn()} />,
    );

    const hidden = container.querySelectorAll('input[type="hidden"]');
    expect(hidden).toHaveLength(2);
    expect(hidden[0]).toHaveAttribute('name', 'labels');
    expect(hidden[0]).toHaveAttribute('value', 'alpha');
    expect(hidden[1]).toHaveAttribute('name', 'labels');
    expect(hidden[1]).toHaveAttribute('value', 'beta');
  });

  it('renders no hidden inputs without a name', () => {
    const { container } = render(<TagInput value={['alpha']} onChange={vi.fn()} />);

    expect(container.querySelectorAll('input[type="hidden"]')).toHaveLength(0);
  });

  it('submits the tags through a native form under the name', () => {
    let entries: [string, FormDataEntryValue][] = [];
    render(
      <form
        data-testid="form"
        onSubmit={e => {
          e.preventDefault();
          entries = Array.from(new FormData(e.currentTarget).entries());
        }}
      >
        <TagInput name="labels" value={['alpha', 'beta']} onChange={vi.fn()} />
      </form>,
    );

    fireEvent.submit(screen.getByTestId('form'));

    expect(entries).toEqual([
      ['labels', 'alpha'],
      ['labels', 'beta'],
    ]);
  });

  it('highlights a suggestion with aria-activedescendant, not aria-selected', async () => {
    const user = userEvent.setup();
    render(<TagInput value={[]} suggestions={['police', 'policy']} onChange={vi.fn()} />);

    const input = screen.getByRole('combobox');
    await user.type(input, 'pol');
    await user.keyboard('{ArrowDown}');

    const activeId = input.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    const active = activeId ? document.getElementById(activeId) : null;
    expect(active).toBe(screen.getByRole('option', { name: 'police' }));
    screen.getAllByRole('option').forEach(option => {
      expect(option).not.toHaveAttribute('aria-selected', 'true');
    });
  });
});

describe('TagInput suggestion hover', () => {
  it('highlights an enabled option on hover and ignores a disabled one', () => {
    render(
      <TagInput
        value={[]}
        suggestions={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta', disabled: true },
        ]}
        onChange={vi.fn()}
      />,
    );
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'a' } });

    const beta = screen.getByRole('option', { name: 'Beta' });
    fireEvent.mouseEnter(beta);
    expect(beta).not.toHaveAttribute('data-highlighted', 'true');

    const alpha = screen.getByRole('option', { name: 'Alpha' });
    fireEvent.mouseEnter(alpha);
    expect(alpha).toHaveAttribute('data-highlighted', 'true');
  });
});

describe('TagInput helperText', () => {
  it('shows the hint and links it as the field description', () => {
    render(<TagInput label="Tags" helperText="One per tag." value={[]} onChange={vi.fn()} />);

    expect(screen.getByText('One per tag.')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveAccessibleDescription('One per tag.');
  });

  it('replaces the hint with the error', () => {
    render(
      <TagInput
        label="Tags"
        helperText="One per tag."
        error="Bad tag."
        value={[]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.queryByText('One per tag.')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveAccessibleDescription('Bad tag.');
  });
});
