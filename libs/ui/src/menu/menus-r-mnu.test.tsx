import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { NotificationMenu } from '../notification-menu/NotificationMenu';

import { DotsFloatingMenu } from './DotsFloatingMenu';
import { FloatingMenu } from './FloatingMenu';

// R-MNU-1..3 and R-MNU-5 behavior (docs-internal/product/overlays-and-modals.md, part C).

describe('FloatingMenu', () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta', disabled: true },
    { value: 'c', label: 'Gamma' },
    { value: 'd', label: 'Delta', disabled: true },
  ];

  it('renders a disabled option as a disabled button that does not call onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<FloatingMenu options={options} value="a" onChange={onChange} ariaLabel="Pick" />);
    await user.click(screen.getByRole('button', { name: 'Pick' }));

    const beta = screen.getByRole('menuitemradio', { name: 'Beta' });
    expect(beta).toBeDisabled();
    await user.click(beta);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Pick' })).toBeInTheDocument();
  });

  it('opens on the selected option when it is enabled', async () => {
    const user = userEvent.setup();
    render(<FloatingMenu options={options} value="c" onChange={vi.fn()} ariaLabel="Pick" />);
    await user.click(screen.getByRole('button', { name: 'Pick' }));
    expect(screen.getByRole('menuitemradio', { name: 'Gamma' })).toHaveFocus();
  });

  it('opens on the first enabled option when the selected one is disabled', async () => {
    const user = userEvent.setup();
    render(<FloatingMenu options={options} value="b" onChange={vi.fn()} ariaLabel="Pick" />);
    await user.click(screen.getByRole('button', { name: 'Pick' }));
    expect(screen.getByRole('menuitemradio', { name: 'Alpha' })).toHaveFocus();
  });

  it('skips disabled options with arrows and wraps, and Home and End pick enabled ends', async () => {
    const user = userEvent.setup();
    render(<FloatingMenu options={options} value="a" onChange={vi.fn()} ariaLabel="Pick" />);
    await user.click(screen.getByRole('button', { name: 'Pick' }));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Gamma' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Alpha' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitemradio', { name: 'Gamma' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('menuitemradio', { name: 'Alpha' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitemradio', { name: 'Gamma' })).toHaveFocus();
  });

  it('renders and selects two options with equal labels but different values', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FloatingMenu
        options={[
          { value: 'x', label: 'Same' },
          { value: 'y', label: 'Same' },
        ]}
        value="x"
        onChange={onChange}
        ariaLabel="Pick"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Pick' }));
    const items = screen.getAllByRole('menuitemradio', { name: 'Same' });
    expect(items).toHaveLength(2);
    await user.click(items[1]);
    expect(onChange).toHaveBeenCalledWith('y');
  });

  it('sets aria-controls on the trigger only while open, matching the popup id', async () => {
    const user = userEvent.setup();
    render(<FloatingMenu options={options} value="a" onChange={vi.fn()} ariaLabel="Pick" />);
    const trigger = screen.getByRole('button', { name: 'Pick' });
    expect(trigger).not.toHaveAttribute('aria-controls');
    await user.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Pick' });
    expect(menu.id).not.toBe('');
    expect(trigger).toHaveAttribute('aria-controls', menu.id);
    await user.keyboard('{Escape}');
    expect(trigger).not.toHaveAttribute('aria-controls');
  });
});

describe('DotsFloatingMenu', () => {
  it('renders and fires two options with the same label by their own onSelect', async () => {
    const user = userEvent.setup();
    const first = vi.fn();
    const second = vi.fn();
    render(
      <DotsFloatingMenu
        ariaLabel="Actions"
        options={[
          { id: 'open-a', label: 'Open', onSelect: first },
          { id: 'open-b', label: 'Open', onSelect: second },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const items = screen.getAllByRole('menuitem', { name: 'Open' });
    expect(items).toHaveLength(2);
    await user.click(items[1]);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('skips disabled options, wraps, and supports Home and End', async () => {
    const user = userEvent.setup();
    render(
      <DotsFloatingMenu
        ariaLabel="Actions"
        options={[
          { id: 'a', label: 'Alpha', onSelect: vi.fn(), disabled: true },
          { id: 'b', label: 'Beta', onSelect: vi.fn() },
          { id: 'c', label: 'Gamma', onSelect: vi.fn(), disabled: true },
          { id: 'd', label: 'Delta', onSelect: vi.fn() },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('menuitem', { name: 'Beta' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Delta' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Beta' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Delta' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'Beta' })).toHaveFocus();
  });

  it('sets aria-controls on the trigger only while open, matching the popup id', async () => {
    const user = userEvent.setup();
    render(
      <DotsFloatingMenu
        ariaLabel="Actions"
        options={[{ id: 'a', label: 'A', onSelect: vi.fn() }]}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Actions' });
    expect(trigger).not.toHaveAttribute('aria-controls');
    await user.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Actions' });
    expect(trigger).toHaveAttribute('aria-controls', menu.id);
    await user.keyboard('{Escape}');
    expect(trigger).not.toHaveAttribute('aria-controls');
  });
});

describe('NotificationMenu popup wiring', () => {
  it('points the bell aria-controls at the panel id only while open', async () => {
    const user = userEvent.setup();
    render(<NotificationMenu notifications={[]} />);
    const trigger = screen.getByRole('button', { name: /notifications/i });
    expect(trigger).not.toHaveAttribute('aria-controls');
    await user.click(trigger);
    const panel = screen.getByRole('dialog');
    expect(panel.id).not.toBe('');
    expect(trigger).toHaveAttribute('aria-controls', panel.id);
  });
});
