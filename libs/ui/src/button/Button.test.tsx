import { createRef, type SubmitEvent } from 'react';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ArrowRight, Trash2 } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './Button';

const classesOf = (el: Element): string[] => (el.getAttribute('class') ?? '').split(/\s+/);

// Type-level contract (R-BTN-1, R-BTN-2). Never rendered: `pnpm typecheck` checks it.
// A directive that no longer matches an error makes typecheck fail, so the contract cannot rot.
export function typeContract() {
  return (
    <>
      <Button icon={Trash2} aria-label="Delete" />
      <Button leftIcon={Trash2} rightIcon={ArrowRight}>
        Label
      </Button>
      {/* @ts-expect-error icon-only form requires aria-label */}
      <Button icon={Trash2} />
      {/* @ts-expect-error icon-only form forbids children */}
      <Button icon={Trash2} aria-label="Delete">
        Text
      </Button>
      {/* @ts-expect-error icon-only form forbids leftIcon */}
      <Button icon={Trash2} aria-label="Delete" leftIcon={ArrowRight} />
      {/* @ts-expect-error icon-only form forbids rightIcon */}
      <Button icon={Trash2} aria-label="Delete" rightIcon={ArrowRight} />
      {/* @ts-expect-error labelled form forbids icon */}
      <Button icon={Trash2} aria-label="Delete">
        Label
      </Button>
      {/* @ts-expect-error isIconOnly is removed */}
      <Button isIconOnly aria-label="Delete" leftIcon={Trash2} />
      {/* @ts-expect-error ButtonIcon accepts components only, not elements */}
      <Button leftIcon={<Trash2 />}>Label</Button>
      {/* @ts-expect-error ButtonIcon accepts components only, not elements */}
      <Button rightIcon={<Trash2 />}>Label</Button>
    </>
  );
}

describe('Button', () => {
  it('has a type-level contract that typecheck verifies', () => {
    expect(typeContract).toBeTypeOf('function');
  });

  describe('rendering and names', () => {
    it('is a button of type "button" named by its label', () => {
      render(<Button>Click me</Button>);

      expect(screen.getByRole('button', { name: 'Click me' })).toHaveAttribute('type', 'button');
    });

    it('lets the caller set type="submit"', () => {
      render(<Button type="submit">Send</Button>);

      expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('type', 'submit');
    });

    it('keeps the label as the accessible name when icons are present and hides the icons', () => {
      render(
        <Button leftIcon={Trash2} rightIcon={ArrowRight}>
          Proceed
        </Button>,
      );
      const button = screen.getByRole('button', { name: 'Proceed' });
      const icons = button.querySelectorAll('svg');

      expect(icons).toHaveLength(2);
      icons.forEach(icon => expect(icon).toHaveAttribute('aria-hidden', 'true'));
    });

    it('forwards the ref to the button element', () => {
      const ref = createRef<HTMLButtonElement>();
      render(<Button ref={ref}>Ref Target</Button>);

      expect(ref.current).toBe(screen.getByRole('button', { name: 'Ref Target' }));
    });

    it('passes native attributes through', () => {
      render(
        <Button data-testid="passthrough" title="Hint">
          Native
        </Button>,
      );

      expect(screen.getByTestId('passthrough')).toHaveAttribute('title', 'Hint');
    });
  });

  describe('icon-only form (R-BTN-1)', () => {
    it('is named by aria-label and renders one hidden icon and no text', () => {
      render(<Button icon={Trash2} aria-label="Delete item" />);
      const button = screen.getByRole('button', { name: 'Delete item' });
      const icons = button.querySelectorAll('svg');

      expect(icons).toHaveLength(1);
      expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
      expect(button).toHaveTextContent('');
    });

    it('invokes onClick', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(<Button icon={Trash2} aria-label="Delete item" onClick={onClick} />);

      await user.click(screen.getByRole('button', { name: 'Delete item' }));

      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('does not leak the icon prop to the DOM', () => {
      render(<Button icon={Trash2} aria-label="Delete item" />);

      expect(screen.getByRole('button', { name: 'Delete item' })).not.toHaveAttribute('icon');
    });

    it('shows a decorative spinner while loading: nothing extra is announced (R-BLK-7)', () => {
      render(<Button isLoading>Save</Button>);

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true');
    });

    it('stays named and disabled while loading, with the spinner as its only icon', () => {
      render(<Button icon={Trash2} aria-label="Delete item" isLoading />);
      const button = screen.getByRole('button', { name: 'Delete item' });

      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAttribute('aria-busy', 'true');
      expect(button.querySelectorAll('svg.animate-spin')).toHaveLength(1);
    });
  });

  describe('activation', () => {
    it('invokes onClick on click', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(<Button onClick={onClick}>Trigger</Button>);

      await user.click(screen.getByRole('button', { name: 'Trigger' }));

      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('activates with Enter when focused', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(<Button onClick={onClick}>Trigger</Button>);

      await user.tab();
      await user.keyboard('{Enter}');

      expect(screen.getByRole('button', { name: 'Trigger' })).toHaveFocus();
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('activates with Space when focused', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(<Button onClick={onClick}>Trigger</Button>);

      await user.tab();
      await user.keyboard(' ');

      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['disabled', { disabled: true }],
      ['loading', { isLoading: true }],
    ])('does not activate by click, Enter or Space while %s', async (_name, props) => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button onClick={onClick} {...props}>
          Blocked
        </Button>,
      );
      const button = screen.getByRole('button', { name: 'Blocked' });

      expect(button.matches(':disabled, [aria-disabled="true"]')).toBe(true);
      await user.click(button);
      button.focus();
      await user.keyboard('{Enter}');
      await user.keyboard(' ');

      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe('loading state (R-BTN-4, R-BTN-7)', () => {
    it('is aria-disabled and aria-busy while loading', () => {
      render(<Button isLoading>Save</Button>);
      const button = screen.getByRole('button', { name: 'Save' });

      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAttribute('aria-busy', 'true');
    });

    it.each([false, true])(
      'keeps focus when loading starts (disabled too: %s) (TD-UI-002)',
      async disabled => {
        const user = userEvent.setup();
        const { rerender } = render(<Button>Save</Button>);
        const button = screen.getByRole('button', { name: 'Save' });
        await user.tab();

        rerender(
          <Button isLoading disabled={disabled}>
            Save
          </Button>,
        );

        expect(button).toBeEnabled();
        expect(button).toHaveFocus();
      },
    );

    it('ignores clicks and keys while loading, also from a parent (TD-UI-002)', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      const onParentClick = vi.fn();
      render(
        <div onClick={onParentClick}>
          <Button isLoading onClick={onClick}>
            Save
          </Button>
        </div>,
      );

      await user.click(screen.getByRole('button', { name: 'Save' }));
      await user.keyboard('{Enter}');
      await user.keyboard(' ');

      expect(onClick).not.toHaveBeenCalled();
      expect(onParentClick).not.toHaveBeenCalled();
    });

    it('does not submit its form while loading, by click or by Enter in a field (TD-UI-002)', async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
      render(
        <form onSubmit={onSubmit}>
          <input aria-label="Name" />
          <Button type="submit" isLoading>
            Save
          </Button>
        </form>,
      );

      await user.click(screen.getByRole('button', { name: 'Save' }));
      await user.type(screen.getByLabelText('Name'), 'x{Enter}');

      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('has no aria-busy attribute at all when not loading', () => {
      render(<Button>Save</Button>);

      expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy');
    });

    it('drops aria-busy again when loading ends', () => {
      const { rerender } = render(<Button isLoading>Save</Button>);
      rerender(<Button>Save</Button>);

      const button = screen.getByRole('button', { name: 'Save' });
      expect(button).not.toHaveAttribute('aria-busy');
      expect(button).toBeEnabled();
    });

    it('keeps the label in the DOM and the accessibility tree, faded out, with the spinner overlaid, so the width holds', () => {
      render(<Button isLoading>Save</Button>);
      const button = screen.getByRole('button', { name: 'Save' });
      const spinners = button.querySelectorAll('svg.animate-spin');

      expect(spinners).toHaveLength(1);
      expect(spinners[0]).toHaveAttribute('aria-hidden', 'true');
      expect(spinners[0].closest('.opacity-0')).toBeNull();
      expect(screen.getByText('Save').closest('.opacity-0')).not.toBeNull();
    });

    it('never hides the label from the accessibility tree while loading', () => {
      render(<Button isLoading>Save</Button>);
      const button = screen.getByRole('button', { name: 'Save' });

      for (
        let n: Element | null = screen.getByText('Save');
        n && n !== button;
        n = n.parentElement
      ) {
        const classes = classesOf(n);
        expect(classes).not.toContain('invisible');
        expect(classes).not.toContain('hidden');
        expect(classes).not.toContain('sr-only');
      }
    });

    it('keeps both icons in the DOM, faded out, while loading', () => {
      render(
        <Button isLoading leftIcon={Trash2} rightIcon={ArrowRight}>
          Save
        </Button>,
      );
      const button = screen.getByRole('button', { name: 'Save' });
      const icons = [...button.querySelectorAll('svg:not(.animate-spin)')];

      expect(icons).toHaveLength(2);
      icons.forEach(icon => expect(icon.closest('.opacity-0')).not.toBeNull());
      expect(button.querySelectorAll('svg.animate-spin')).toHaveLength(1);
    });

    it('shows nothing faded when not loading', () => {
      render(
        <Button leftIcon={Trash2} rightIcon={ArrowRight}>
          Save
        </Button>,
      );
      const button = screen.getByRole('button', { name: 'Save' });

      expect(button.querySelector('.opacity-0')).toBeNull();
      expect(button.querySelector('.animate-spin')).toBeNull();
      expect(button.querySelectorAll('svg')).toHaveLength(2);
    });
  });

  describe('aria-disabled path used by SaveButton', () => {
    it('stays a focusable, natively enabled button', async () => {
      const user = userEvent.setup();
      render(<Button aria-disabled="true">Save</Button>);
      const button = screen.getByRole('button', { name: 'Save' });

      await user.tab();

      expect(button).toBeEnabled();
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveFocus();
    });

    it('leaves blocking the action to the caller: onClick is still wired', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button aria-disabled="true" onClick={onClick}>
          Save
        </Button>,
      );

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('ignores clicks once loading', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button aria-disabled="true" isLoading onClick={onClick}>
          Save
        </Button>,
      );

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(onClick).not.toHaveBeenCalled();
    });
  });

  // jsdom cannot measure layout, so for R-BTN-3 these classes stand in for the layout contract:
  // the `text` button keeps its line height (h-auto), gets a larger hit area from a pseudo-element
  // (after:-inset-*, so the line box does not grow) and has the standard focus ring.
  describe('text variant (R-BTN-3)', () => {
    it.each([false, true])(
      'keeps its line height and gets a hit area (destructive: %s)',
      destructive => {
        render(
          <Button variant="text" destructive={destructive}>
            Inline action
          </Button>,
        );
        const classes = classesOf(screen.getByRole('button', { name: 'Inline action' }));

        expect(classes).toContain('h-auto');
        expect(classes).not.toContain('min-h-6');
        expect(classes.some(c => /after:-inset/.test(c))).toBe(true);
      },
    );

    it.each(['primary', 'secondary', 'ghost', 'text'] as const)(
      'the %s variant has the standard focus ring',
      variant => {
        render(<Button variant={variant}>Action</Button>);

        expect(classesOf(screen.getByRole('button', { name: 'Action' }))).toContain(
          'focus-visible:focus-ring',
        );
      },
    );
  });

  describe('positioning', () => {
    it('is relative by default', () => {
      render(<Button>Go</Button>);
      expect(classesOf(screen.getByRole('button'))).toContain('relative');
    });

    it.each(['absolute', 'fixed', 'sticky'])(
      'keeps a caller %s position and drops the base relative class',
      position => {
        render(<Button className={`${position} right-1`}>Go</Button>);
        const classes = classesOf(screen.getByRole('button'));
        expect(classes).toContain(position);
        expect(classes).not.toContain('relative');
      },
    );

    it('keeps relative when the caller class only resembles a position', () => {
      render(<Button className="not-absolute-x">Go</Button>);
      expect(classesOf(screen.getByRole('button'))).toContain('relative');
    });
  });
});
