import type { ReactElement } from 'react';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Autosuggest } from './autosuggest';
import { Checkbox } from './checkbox';
import { DatePicker } from './date-picker';
import { FileUploader } from './file-uploader';
import { Input } from './input';
import { Select } from './select';
import { TagInput, TagSelect } from './tag-input';
import { Toggle } from './toggle';

// Behavior preservation for R-BLK-2 and R-BLK-3: every form control keeps its label
// association, its error exposure and the containerClassName on the outer wrapper.

interface Case {
  name: string;
  render: (extra: { error?: string; containerClassName?: string }) => ReactElement;
  /** Controls with error wiring (aria-describedby on an element, error id `f-error`). */
  hasError: boolean;
  /** False where the label is not tied to a labellable element today (control-specific fix, R12). */
  labelled?: boolean;
}

const cases: Case[] = [
  {
    name: 'Input',
    hasError: true,
    render: extra => <Input id="f" label="Field label" {...extra} />,
  },
  {
    name: 'Select',
    hasError: true,
    render: extra => (
      <Select id="f" label="Field label" options={[{ value: 'a', label: 'A' }]} {...extra} />
    ),
  },
  {
    name: 'Autosuggest',
    hasError: true,
    render: extra => (
      <Autosuggest
        id="f"
        label="Field label"
        value=""
        onChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        getOptionKey={(i: { id: string }) => i.id}
        getOptionLabel={(i: { id: string }) => i.id}
        {...extra}
      />
    ),
  },
  {
    name: 'DatePicker',
    hasError: true,
    render: extra => <DatePicker id="f" label="Field label" onChange={vi.fn()} {...extra} />,
  },
  {
    name: 'TagInput',
    hasError: true,
    render: extra => (
      <TagInput id="f" label="Field label" value={[]} onChange={vi.fn()} {...extra} />
    ),
  },
  {
    name: 'TagSelect',
    hasError: true,
    labelled: false,
    render: extra => (
      <TagSelect
        id="f"
        label="Field label"
        options={[{ value: 'a', label: 'A' }]}
        value={[]}
        onChange={vi.fn()}
        {...extra}
      />
    ),
  },
  {
    name: 'Checkbox',
    hasError: true,
    render: extra => <Checkbox id="f" label="Field label" {...extra} />,
  },
  {
    name: 'Toggle',
    hasError: false,
    render: extra => <Toggle id="f" label="Field label" {...extra} />,
  },
  {
    name: 'FileUploader',
    hasError: true,
    labelled: false,
    render: extra => <FileUploader id="f" label="Field label" {...extra} />,
  },
];

describe.each(cases)('$name form field behavior', c => {
  it.runIf(c.labelled !== false)('associates the label with the control', () => {
    render(c.render({}));
    expect(screen.getByLabelText('Field label')).toBeInTheDocument();
  });

  it('puts containerClassName on the outer wrapper', () => {
    const { container } = render(c.render({ containerClassName: 'outer-x' }));
    expect(container.firstChild).toHaveClass('outer-x');
  });

  it.runIf(c.hasError)('exposes the error text and links it with aria-describedby', () => {
    render(c.render({ error: 'Something is wrong' }));
    const message = document.getElementById('f-error');
    expect(message).toHaveTextContent('Something is wrong');
    const described = document.querySelector('[aria-describedby~="f-error"]');
    expect(described).not.toBeNull();
  });

  it.runIf(c.hasError)('renders the error with role="alert"', () => {
    render(c.render({ error: 'Something is wrong' }));
    expect(document.getElementById('f-error')).toHaveAttribute('role', 'alert');
  });

  // FileUploader skipped: its drop zone is a native button that never carries aria-invalid
  // (see 'FileUploader error exposure' below for the describedby and role=alert check).
  it.runIf(c.hasError && c.name !== 'FileUploader')(
    'sets aria-invalid on the control when there is an error',
    () => {
      render(c.render({ error: 'Something is wrong' }));
      expect(document.querySelector('[aria-invalid="true"]')).not.toBeNull();
    },
  );

  it.runIf(c.hasError)('does not set aria-invalid without an error', () => {
    render(c.render({}));
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

describe('Select hint', () => {
  it('renders the hint with id `-hint` and links it through aria-describedby', () => {
    render(
      <Select id="s" label="L" options={[{ value: 'a', label: 'A' }]} helperText="Pick one" />,
    );
    expect(document.getElementById('s-hint')).toHaveTextContent('Pick one');
    expect(screen.getByRole('combobox')).toHaveAttribute(
      'aria-describedby',
      expect.stringContaining('s-hint'),
    );
  });

  it('shows the error instead of the hint and links only the error', () => {
    render(
      <Select
        id="s"
        label="L"
        options={[{ value: 'a', label: 'A' }]}
        helperText="Pick one"
        error="Bad"
      />,
    );
    expect(screen.queryByText('Pick one')).not.toBeInTheDocument();
    const describedBy = screen.getByRole('combobox').getAttribute('aria-describedby') ?? '';
    expect(describedBy).toContain('s-error');
    expect(describedBy).not.toContain('s-hint');
  });
});

describe('Toggle wrapper', () => {
  it('puts containerClassName on the outer wrapper that contains the label and the switch', () => {
    const { container } = render(<Toggle id="t" label="Auto" containerClassName="outer-t" />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toHaveClass('outer-t');
    expect(wrapper).toContainElement(screen.getByRole('switch'));
    expect(wrapper).toContainElement(screen.getByText('Auto'));
  });
});

describe('FileUploader error exposure', () => {
  it('links the drop zone to a role=alert error through aria-describedby', () => {
    render(<FileUploader id="f" label="Field label" error="Something is wrong" />);
    const dropZone = screen.getByRole('button', { name: /field label/i });
    const error = document.getElementById('f-error');
    expect(error).toHaveAttribute('role', 'alert');
    expect(error).toHaveTextContent('Something is wrong');
    expect(dropZone.getAttribute('aria-describedby')?.split(/\s+/)).toContain('f-error');
  });
});

describe('FileUploader label association', () => {
  const file = new File(['{}'], 'a.json', { type: 'application/json' });

  it('targets the file input from the label when no file is selected', () => {
    const { container } = render(<FileUploader id="f" label="Field label" />);
    const label = container.querySelector('label');
    expect(label).toHaveAttribute('for', 'f');
    expect(container.querySelector('input[type="file"]')).toHaveAttribute('id', 'f');
  });

  it('clicking the label opens the file input when no file is selected', async () => {
    const { container } = render(<FileUploader id="f" label="Field label" />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const onClick = vi.fn((e: Event) => e.preventDefault());
    input.addEventListener('click', onClick);
    await userEvent.setup().click(container.querySelector('label') as HTMLElement);
    expect(onClick).toHaveBeenCalled();
  });

  it('does not target the file input from the label when a file is selected', async () => {
    const { container } = render(<FileUploader id="f" label="Field label" defaultValue={file} />);
    const label = container.querySelector('label');
    expect(label).not.toHaveAttribute('for');
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const onClick = vi.fn((e: Event) => e.preventDefault());
    input.addEventListener('click', onClick);
    await userEvent.setup().click(label as HTMLElement);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Autosuggest active option', () => {
  it('marks the highlighted option with data-highlighted and never uses aria-selected for it', async () => {
    const user = userEvent.setup();
    render(
      <Autosuggest
        label="Search"
        value="Comm"
        onChange={vi.fn()}
        items={[{ id: '1' }, { id: '2' }]}
        onSelect={vi.fn()}
        getOptionKey={(i: { id: string }) => i.id}
        getOptionLabel={(i: { id: string }) => `Item ${i.id}`}
      />,
    );
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('{ArrowDown}');
    const options = screen.getAllByRole('option');
    expect(options.filter(o => o.getAttribute('aria-selected') === 'true')).toHaveLength(0);
    expect(options.filter(o => o.getAttribute('data-highlighted') === 'true')).toHaveLength(1);
  });
});
