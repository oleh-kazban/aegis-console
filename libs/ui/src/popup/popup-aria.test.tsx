import { type ReactElement, useState } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Autosuggest } from '../autosuggest/Autosuggest';
import { DatePicker } from '../date-picker/DatePicker';
import { DotsFloatingMenu } from '../menu/DotsFloatingMenu';
import { FloatingMenu } from '../menu/FloatingMenu';
import { Modal } from '../modal';
import { NotificationMenu } from '../notification-menu/NotificationMenu';
import { Select } from '../select/Select';
import { TableColumnVisibility } from '../table/TableColumnVisibility';
import { TagInput } from '../tag-input/TagInput';
import { TagSelect } from '../tag-input/TagSelect';

// R-TOP-7 and R-TOP-8 for the nine components that use usePopup (docs-internal/product/overlays-and-modals.md).
// `aria-controls` exists only while the popup exists and then equals the popup id.

function AutosuggestHarness() {
  const [value, setValue] = useState('');
  return (
    <Autosuggest
      label="Search"
      value={value}
      onChange={setValue}
      items={[{ id: '1', name: 'Community Framework' }]}
      onSelect={vi.fn()}
      getOptionKey={item => item.id}
      getOptionLabel={item => item.name}
    />
  );
}

interface Case {
  name: string;
  ui: () => ReactElement;
  trigger: () => HTMLElement;
  popup: () => HTMLElement;
  open: (user: UserEvent, trigger: HTMLElement) => Promise<void>;
}

const click = (user: UserEvent, trigger: HTMLElement) => user.click(trigger);

const CASES: Case[] = [
  {
    name: 'Select',
    ui: () => <Select label="Pick" options={[{ value: 'a', label: 'Alpha' }]} />,
    trigger: () => screen.getByRole('combobox'),
    popup: () => screen.getByRole('listbox'),
    open: click,
  },
  {
    name: 'Autosuggest',
    ui: () => <AutosuggestHarness />,
    trigger: () => screen.getByRole('combobox'),
    popup: () => screen.getByRole('listbox'),
    open: async user => {
      await user.type(screen.getByRole('combobox'), 'Com');
    },
  },
  {
    name: 'DatePicker',
    ui: () => <DatePicker value="2025-10-25" onChange={vi.fn()} />,
    trigger: () => screen.getByRole('button', { name: /select date/i }),
    popup: () => screen.getByRole('dialog', { name: /select date/i }),
    open: click,
  },
  {
    name: 'TagInput',
    ui: () => (
      <TagInput id="tags" value={[]} suggestions={['military', 'police']} onChange={vi.fn()} />
    ),
    trigger: () => screen.getByRole('combobox'),
    popup: () => screen.getByRole('listbox'),
    open: async user => {
      await user.type(screen.getByRole('combobox'), 'pol');
    },
  },
  {
    name: 'TagSelect',
    ui: () => (
      <TagSelect options={[{ value: 'a', label: 'Alpha' }]} value={[]} onChange={vi.fn()} />
    ),
    trigger: () => screen.getByRole('combobox'),
    popup: () => screen.getByRole('listbox'),
    open: click,
  },
  {
    name: 'FloatingMenu',
    ui: () => (
      <FloatingMenu
        options={[{ value: 'a', label: 'Alpha' }]}
        value="a"
        onChange={vi.fn()}
        ariaLabel="Switcher"
      />
    ),
    trigger: () => screen.getByRole('button', { name: /switcher/i }),
    popup: () => screen.getByRole('menu'),
    open: click,
  },
  {
    name: 'DotsFloatingMenu',
    ui: () => (
      <DotsFloatingMenu
        options={[{ id: 'edit', label: 'Edit', onSelect: vi.fn() }]}
        ariaLabel="Actions"
      />
    ),
    trigger: () => screen.getByRole('button', { name: /actions/i }),
    popup: () => screen.getByRole('menu'),
    open: click,
  },
  {
    name: 'NotificationMenu',
    ui: () => (
      <NotificationMenu
        notifications={[{ id: 'n1', title: 'Hello', timestamp: 'now', read: false }]}
      />
    ),
    trigger: () => screen.getByRole('button', { name: /notifications/i }),
    popup: () => screen.getByRole('dialog', { name: 'Notifications' }),
    open: click,
  },
  {
    name: 'TableColumnVisibility',
    ui: () => (
      <TableColumnVisibility
        columns={[{ id: 'a', label: 'Alpha', isVisible: true }]}
        onColumnVisibilityChange={vi.fn()}
      />
    ),
    trigger: () => screen.getByRole('button', { name: /columns/i }),
    popup: () => screen.getByRole('dialog', { name: 'Toggle column visibility' }),
    open: click,
  },
];

describe.each(CASES)('$name popup props (R-TOP-7)', ({ ui, trigger, popup, open }) => {
  it('has no aria-controls while closed and aria-expanded is false', () => {
    render(ui());
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger()).not.toHaveAttribute('aria-controls');
  });

  it('points aria-controls at the open popup id', async () => {
    const user = userEvent.setup();
    render(ui());
    await open(user, trigger());

    const popupEl = popup();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(popupEl.id).not.toBe('');
    expect(trigger()).toHaveAttribute('aria-controls', popupEl.id);
  });

  it('drops aria-controls again after Escape', async () => {
    const user = userEvent.setup();
    render(ui());
    await open(user, trigger());

    await user.keyboard('{Escape}');

    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger()).not.toHaveAttribute('aria-controls');
  });
});

describe('TagInput open state (R-TOP-7, TD-UI-031)', () => {
  it('removes the listbox from the DOM after Escape, not just hides it', async () => {
    const user = userEvent.setup();
    render(
      <TagInput id="tags" value={[]} suggestions={['military', 'police']} onChange={vi.fn()} />,
    );
    const input = screen.getByRole('combobox');

    await user.type(input, 'pol');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox', { hidden: true })).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-controls');
    expect(input).toHaveFocus();
  });
});

describe('popups inside a Modal (R-TOP-1, R-TOP-8)', () => {
  it('a Select popup opened in a Modal is inside the dialog and positioned', async () => {
    const user = userEvent.setup();
    render(
      <Modal title="Form" onClose={vi.fn()}>
        <Select label="Pick" options={[{ value: 'a', label: 'Alpha' }]} />
      </Modal>,
    );

    await user.click(screen.getByRole('combobox'));

    const listbox = screen.getByRole('listbox');
    expect(listbox.closest('dialog')).toBe(document.querySelector('dialog'));
    expect(listbox.style.top).toMatch(/^-?\d+(\.\d+)?px$/);
    expect(listbox.style.top).not.toBe('-9999px');
    expect(listbox.style.left).toMatch(/^-?\d+(\.\d+)?px$/);
    expect(listbox.style.left).not.toBe('-9999px');
  });

  it('the same popup is a child of document.body when no Modal is open', async () => {
    const user = userEvent.setup();
    render(<Select label="Pick" options={[{ value: 'a', label: 'Alpha' }]} />);

    await user.click(screen.getByRole('combobox'));

    expect(screen.getByRole('listbox').closest('dialog')).toBeNull();
  });
});

describe('Escape inside a Modal (Q-1)', () => {
  it('closes only the popup: default prevented and the Modal onClose is not called', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal title="Form" onClose={onClose}>
        <Select label="Pick" options={[{ value: 'a', label: 'Alpha' }]} />
      </Modal>,
    );
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    const notPrevented = fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });

    expect(notPrevented).toBe(false);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector('dialog')).toBeInTheDocument();
  });
});
