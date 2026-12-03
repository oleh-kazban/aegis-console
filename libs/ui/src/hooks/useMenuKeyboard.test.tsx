import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { useMenuKeyboard } from './useMenuKeyboard';

/*
 * Assumed API (R-MNU-1), shared by FloatingMenu and DotsFloatingMenu:
 *
 *   useMenuKeyboard({ isEnabled, count, isOpen, isPositioned, initialIndex? }) => {
 *     optionRef: (index: number) => (element: HTMLElement | null) => void;
 *     onOptionKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
 *   }
 *
 * - isEnabled: boolean[] or (index) => boolean.
 * - When isOpen && isPositioned turns true, focus moves to initialIndex if that option is
 *   enabled, otherwise to the first enabled option. Nothing is focused when all are disabled.
 * - ArrowDown/ArrowUp wrap and skip disabled options; Home/End go to the first/last enabled one.
 *   The handled key calls preventDefault. Other keys are ignored.
 */

interface HarnessProps {
  isEnabled: boolean[] | ((index: number) => boolean);
  count?: number;
  isOpen?: boolean;
  isPositioned?: boolean;
  initialIndex?: number;
}

function Harness({
  isEnabled,
  count = 4,
  isOpen = true,
  isPositioned = true,
  initialIndex,
}: HarnessProps) {
  const { optionRef, onOptionKeyDown } = useMenuKeyboard({
    isEnabled,
    count,
    isOpen,
    isPositioned,
    initialIndex,
  });
  return (
    <div>
      {Array.from({ length: count }, (_, index) => (
        <button
          key={index}
          type="button"
          ref={optionRef(index)}
          onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) =>
            onOptionKeyDown(event, index)
          }
        >
          {`Option ${index}`}
        </button>
      ))}
    </div>
  );
}

const option = (index: number) => screen.getByRole('button', { name: `Option ${index}` });

describe('useMenuKeyboard', () => {
  it('focuses the first enabled option when the menu opens positioned', () => {
    render(<Harness isEnabled={[false, true, true, true]} />);
    expect(option(1)).toHaveFocus();
  });

  it('focuses the initial option when it is enabled', () => {
    render(<Harness isEnabled={[true, true, true, true]} initialIndex={2} />);
    expect(option(2)).toHaveFocus();
  });

  it('falls back to the first enabled option when the initial one is disabled', () => {
    render(<Harness isEnabled={[false, true, false, true]} initialIndex={2} />);
    expect(option(1)).toHaveFocus();
  });

  it('does not focus anything while closed or not yet positioned', () => {
    const { rerender } = render(<Harness isEnabled={[true, true]} count={2} isOpen={false} />);
    expect(document.body).toHaveFocus();
    rerender(<Harness isEnabled={[true, true]} count={2} isOpen isPositioned={false} />);
    expect(document.body).toHaveFocus();
    rerender(<Harness isEnabled={[true, true]} count={2} isOpen isPositioned />);
    expect(option(0)).toHaveFocus();
  });

  it('moves down with ArrowDown and wraps to the first option', async () => {
    const user = userEvent.setup();
    render(<Harness isEnabled={[true, true, true]} count={3} />);
    await user.keyboard('{ArrowDown}');
    expect(option(1)).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(option(0)).toHaveFocus();
  });

  it('moves up with ArrowUp and wraps to the last option', async () => {
    const user = userEvent.setup();
    render(<Harness isEnabled={[true, true, true]} count={3} />);
    await user.keyboard('{ArrowUp}');
    expect(option(2)).toHaveFocus();
  });

  it('skips disabled options in both directions, including across the wrap', async () => {
    const user = userEvent.setup();
    render(<Harness isEnabled={[true, false, true, false]} />);
    await user.keyboard('{ArrowDown}');
    expect(option(2)).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(option(0)).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(option(2)).toHaveFocus();
  });

  it('jumps to the first and last enabled options with Home and End', async () => {
    const user = userEvent.setup();
    render(<Harness isEnabled={[false, true, true, false]} />);
    await user.keyboard('{End}');
    expect(option(2)).toHaveFocus();
    await user.keyboard('{Home}');
    expect(option(1)).toHaveFocus();
  });

  it('accepts a predicate for isEnabled', async () => {
    const user = userEvent.setup();
    render(<Harness isEnabled={index => index % 2 === 1} />);
    expect(option(1)).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(option(3)).toHaveFocus();
  });

  it('does nothing when every option is disabled', () => {
    render(<Harness isEnabled={[false, false]} count={2} />);
    expect(document.body).toHaveFocus();
    const first = option(0);
    first.focus();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    });
    first.dispatchEvent(event);
    expect(first).toHaveFocus();
  });

  it('prevents default on handled keys only', () => {
    render(<Harness isEnabled={[true, true]} count={2} />);
    const handled = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    });
    option(0).dispatchEvent(handled);
    expect(handled.defaultPrevented).toBe(true);
    const ignored = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    option(0).dispatchEvent(ignored);
    expect(ignored.defaultPrevented).toBe(false);
  });
});
