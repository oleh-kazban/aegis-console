/// <reference types="vite/client" />
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Checkbox } from '../checkbox/Checkbox';
import { DatePicker } from '../date-picker/DatePicker';
import { PasswordInput } from '../input/PasswordInput';
import { Notice } from '../notice/Notice';
import { Pagination } from '../pagination/Pagination';
import { Select } from '../select/Select';
import { TableBulkActions } from '../table/TableBulkActions';
import { Tag } from '../tag/Tag';
import { TagSelect } from '../tag-input/TagSelect';
import { Toggle } from '../toggle/Toggle';

// R-BTN-8 (docs-internal/product/ui-foundations.md, part B): icon actions in the kit are icon-only
// Buttons with a target of at least 24 px, and Toggle and Checkbox get a 24 px minimum target.

const TAG_OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
];

const classesOf = (el: Element): string[] => (el.getAttribute('class') ?? '').split(/\s+/);

// A target is at least 24 px when it has min-h-6 and min-w-6, size-6 or larger, h-6 and w-6 or
// larger, or a pseudo-element hit area (after:-inset-*) that extends a smaller visible box.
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

// The element or an ancestor up to (not including) the render container carries the target.
const hasMinTargetInChain = (el: Element, container: Element): boolean => {
  for (let n: Element | null = el; n && n !== container; n = n.parentElement) {
    if (hasMinTarget(n)) return true;
  }
  return false;
};

describe('icon actions use the kit icon button (R-BTN-8)', () => {
  it('PasswordInput toggle has a 24px target, a focus ring and works by keyboard', async () => {
    const user = userEvent.setup();
    render(<PasswordInput label="Password" />);
    const toggle = screen.getByRole('button', { name: 'Show password' });

    expect(hasMinTarget(toggle)).toBe(true);
    expect(classesOf(toggle)).toContain('focus-visible:focus-ring');
    expect(toggle).toHaveAttribute('type', 'button');
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeInTheDocument();
  });

  it('PasswordInput toggle is disabled with the field', () => {
    render(<PasswordInput label="Password" disabled />);

    expect(screen.getByRole('button', { name: 'Show password' })).toBeDisabled();
  });

  it('Select clear button has a 24px target and clears the value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select
        label="Pick"
        options={[{ value: 'a', label: 'Alpha' }]}
        defaultValue="a"
        clearable
        onChange={onChange}
      />,
    );
    const clear = screen.getByRole('button', { name: 'Clear selection' });

    expect(hasMinTarget(clear)).toBe(true);
    expect(classesOf(clear)).toContain('focus-visible:focus-ring');
    await user.click(clear);
    expect(onChange).toHaveBeenCalledWith(null, null);
  });

  it('Tag remove button has a 24px target and removes', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(<Tag onRemove={onRemove}>Livonia</Tag>);
    const remove = screen.getByRole('button', { name: 'Remove Livonia' });

    expect(hasMinTarget(remove)).toBe(true);
    expect(classesOf(remove)).toContain('focus-visible:focus-ring');
    await user.click(remove);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('Tag remove button is disabled with the tag', () => {
    render(
      <Tag disabled onRemove={vi.fn()}>
        Livonia
      </Tag>,
    );

    expect(screen.getByRole('button', { name: 'Remove Livonia' })).toBeDisabled();
  });

  it('Notice close button has a 24px target and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Notice onClose={onClose}>Heads up</Notice>);
    const close = screen.getByRole('button', { name: 'Dismiss notice' });

    expect(hasMinTarget(close)).toBe(true);
    expect(classesOf(close)).toContain('focus-visible:focus-ring');
    await user.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('every icon action renders one hidden icon and no visible text', () => {
    render(
      <>
        <PasswordInput label="Password" />
        <Tag onRemove={vi.fn()}>Livonia</Tag>
        <Notice onClose={vi.fn()}>Heads up</Notice>
      </>,
    );

    for (const name of ['Show password', 'Remove Livonia', 'Dismiss notice']) {
      const button = screen.getByRole('button', { name });
      expect(button.querySelectorAll('svg'), name).toHaveLength(1);
      expect(button, name).toHaveTextContent('');
    }
  });
});

// The 24px activating element is the label wrapper: clicking it (not the input) must change the
// control. jsdom cannot measure, so size classes stand in for the pixel size.
describe('Toggle and Checkbox have a 24px activating element (R-BTN-8)', () => {
  it('Toggle without a label: clicking the wrapper turns the switch on', async () => {
    const user = userEvent.setup();
    const { container } = render(<Toggle aria-label="Enabled" />);
    const wrapper = screen.getByRole('switch').closest('label');

    expect(wrapper).not.toBeNull();
    expect(hasMinTargetInChain(wrapper as Element, container.parentElement as Element)).toBe(true);
    await user.click(wrapper as Element);
    expect(screen.getByRole('switch')).toBeChecked();
  });

  it('Checkbox without a label: clicking the wrapper checks the box', async () => {
    const user = userEvent.setup();
    const { container } = render(<Checkbox aria-label="Accept" />);
    const wrapper = screen.getByRole('checkbox').closest('label');

    expect(wrapper).not.toBeNull();
    expect(hasMinTargetInChain(wrapper as Element, container.parentElement as Element)).toBe(true);
    await user.click(wrapper as Element);
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('Toggle and Checkbox with a label: clicking the label changes them', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Toggle label="Enabled" />
        <Checkbox label="Accept" />
      </>,
    );

    await user.click(screen.getByText('Enabled'));
    await user.click(screen.getByText('Accept'));

    expect(screen.getByRole('switch')).toBeChecked();
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('Toggle and Checkbox are still operable by keyboard', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Toggle label="Enabled" />
        <Checkbox label="Accept" />
      </>,
    );

    await user.tab();
    await user.keyboard(' ');
    await user.tab();
    await user.keyboard(' ');

    expect(screen.getByRole('switch')).toBeChecked();
    expect(screen.getByRole('checkbox')).toBeChecked();
  });
});

describe('migrated icon actions keep their behavior (CR-7)', () => {
  it('Select clear does not open the popup', async () => {
    const user = userEvent.setup();
    render(
      <Select label="Pick" options={[{ value: 'a', label: 'Alpha' }]} defaultValue="a" clearable />,
    );

    await user.click(screen.getByRole('button', { name: 'Clear selection' }));

    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
  });

  it('DatePicker clear does not open the calendar', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatePicker value="2025-10-25" onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /clear date/i }));

    expect(onChange).toHaveBeenCalledWith(undefined);
    expect(screen.getByRole('button', { name: /select date/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('TagSelect clear-all clears and does not open the popup', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TagSelect options={TAG_OPTIONS} value={['a', 'b']} onChange={onChange} clearable />);

    await user.click(screen.getByRole('button', { name: 'Clear all selections' }));

    expect(onChange).toHaveBeenCalledWith([]);
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
  });

  it('a Tag remove inside TagSelect removes the value and does not open the popup', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TagSelect options={TAG_OPTIONS} value={['a', 'b']} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Remove Beta' }));

    expect(onChange).toHaveBeenCalledWith(['a']);
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
  });

  it('TableBulkActions clear calls onClearSelection', async () => {
    const user = userEvent.setup();
    const onClearSelection = vi.fn();
    render(<TableBulkActions selectedCount={2} onClearSelection={onClearSelection} />);

    await user.click(screen.getByRole('button', { name: 'Clear selection' }));

    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });

  it('Pagination arrows stay focusable with aria-disabled and ignore clicks while disabled', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={3} totalPages={10} onPageChange={onPageChange} disabled />);

    for (const name of ['Go to previous page', 'Go to next page']) {
      const arrow = screen.getByRole('button', { name });
      expect(arrow).not.toBeDisabled();
      expect(arrow).toHaveAttribute('aria-disabled', 'true');
      arrow.focus();
      expect(arrow).toHaveFocus();
      await user.click(arrow);
    }

    expect(onPageChange).not.toHaveBeenCalled();
  });
});

// ---- Source scans (libs/ui must not import node:fs, so sources come from import.meta.glob) ----

const kitGlob = import.meta.glob('../**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const webGlob = import.meta.glob('../../../../apps/web/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const stripComments = (s: string): string =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('//'))
    .join('\n');

const isTestFile = (p: string): boolean => /\.(test|spec)\.tsx?$/.test(p);
const isStory = (p: string): boolean => /\.stories\.tsx?$/.test(p);

const kit = Object.entries(kitGlob)
  .filter(([p]) => !isTestFile(p) && !isStory(p))
  .map(
    ([p, c]) => [p.replace(/^\.\.\//, '').replace(/^\.\//, 'button/'), stripComments(c)] as const,
  );

// Every raw <button> left in libs/ui/src after R-BTN-8, as `file: allowed count`. Anything not
// listed must use Button. Icon actions (clear, remove, close, dismiss, paging arrows) are NOT
// allowed here: they use the icon-only Button.
const RAW_BUTTON_ALLOWLIST: Readonly<Record<string, number>> = {
  // The kit Button itself.
  'button/Button.tsx': 1,
  // Combobox-style field triggers: the whole field surface opens a popup, they are not icon actions.
  'select/Select.tsx': 1,
  // The drop zone is a native button that opens the file dialog, not an icon action.
  'file-uploader/FileUploaderParts.tsx': 1,
  'date-picker/DatePicker.tsx': 1,
  'time-picker/TimePicker.tsx': 1,
  // role="option" cell in a listbox column.
  'time-picker/TimeColumn.tsx': 1,
  // Menu triggers and menu items carry popup ARIA (aria-haspopup, role="menuitem*").
  'menu/DotsFloatingMenu.tsx': 1,
  'menu/FloatingMenu.tsx': 1,
  // Bell trigger, labelled text actions ("Mark all as read", "View all") and the item row.
  // The per-item dismiss (an icon action) is not allowed: 5 of the 6 buttons stay.
  'notification-menu/NotificationMenu.tsx': 3,
  'notification-menu/NotificationRow.tsx': 2,
  // Page-number buttons are labelled by number; the four arrow buttons use Button.
  'pagination/Pagination.tsx': 1,
  // Sortable column header, a labelled control with its own aria-sort wiring.
  'table/Table.tsx': 1,
  // Drag handle (listeners from dnd). The clear-search, "Show all" and "Reset" actions use Button.
  'table/TableColumnVisibility.tsx': 1,
  // role="tab" in a tablist.
  'tabs/Tabs.tsx': 1,
  // Breadcrumb crumb as a labelled button. The ellipsis ("Show more") icon action is not allowed.
  'breadcrumbs/Breadcrumbs.tsx': 1,
};

const countRawButtons = (source: string): number => (source.match(/<button\b/g) ?? []).length;

describe('raw <button> in kit sources (R-BTN-8)', () => {
  it('sanity: the scan sees the kit sources', () => {
    expect(kit.length).toBeGreaterThan(50);
    expect(kit.some(([p]) => p === 'button/Button.tsx')).toBe(true);
  });

  it('allows only the listed files and counts', () => {
    const found: Record<string, number> = {};
    for (const [p, c] of kit) {
      const n = countRawButtons(c);
      if (n > 0) found[p] = n;
    }
    const excess = Object.entries(found)
      .filter(([p, n]) => n > (RAW_BUTTON_ALLOWLIST[p] ?? 0))
      .map(([p, n]) => `${p}: ${n} raw <button>, ${RAW_BUTTON_ALLOWLIST[p] ?? 0} allowed`);

    expect(excess).toEqual([]);
  });

  it('keeps the allowlist honest: every entry still has that many raw buttons or fewer', () => {
    const stale = Object.entries(RAW_BUTTON_ALLOWLIST)
      .filter(([p, n]) => countRawButtons(kit.find(([k]) => k === p)?.[1] ?? '') < n)
      .map(([p]) => p);

    expect(stale).toEqual([]);
  });
});

describe('Button API cleanup (R-BTN-1, R-BTN-2, R-BTN-6)', () => {
  const button = (name: string): string => kit.find(([p]) => p === name)?.[1] ?? '';

  it('removes isIconOnly from the kit, its stories and the web app', () => {
    const offenders = [
      ...kit,
      ...Object.entries(kitGlob).filter(([p]) => isStory(p)),
      ...Object.entries(webGlob).filter(([p]) => !isTestFile(p)),
    ]
      .filter(([, c]) => c.includes('isIconOnly'))
      .map(([p]) => p);

    expect(offenders).toEqual([]);
  });

  it('Button does not use cloneElement or isValidElement', () => {
    expect(button('button/Button.tsx')).not.toMatch(/cloneElement|isValidElement/);
    expect(button('button/Button.types.ts')).not.toMatch(/ReactElement/);
  });

  it('Button does not introduce customClassName', () => {
    expect(button('button/Button.tsx')).not.toContain('customClassName');
    expect(button('button/Button.types.ts')).not.toContain('customClassName');
  });
});
