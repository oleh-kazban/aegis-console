import { createRef, type ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Modal } from '../modal';

import { Tooltip } from './Tooltip';
import { TOOLTIP_CLOSE_DELAY_MS, TOOLTIP_OPEN_DELAY_MS } from './tooltip.constants';
import { calculateTooltipPosition } from './tooltip.utils';

describe('calculateTooltipPosition', () => {
  const triggerRect = {
    top: 100,
    bottom: 136,
    left: 200,
    right: 236,
    width: 36,
    height: 36,
  };
  const tooltipRect = { width: 80, height: 24 };

  it('calculates top placement correctly', () => {
    const pos = calculateTooltipPosition(triggerRect, tooltipRect, 'top', {
      gap: 6,
      padding: 8,
      windowWidth: 1000,
      windowHeight: 800,
    });
    expect(pos.placement).toBe('top');
    expect(pos.top).toBe(100 - 24 - 6); // 70
    expect(pos.left).toBe(200 + 18 - 40); // 178
  });

  it('calculates bottom placement correctly', () => {
    const pos = calculateTooltipPosition(triggerRect, tooltipRect, 'bottom', {
      gap: 6,
      padding: 8,
      windowWidth: 1000,
      windowHeight: 800,
    });
    expect(pos.placement).toBe('bottom');
    expect(pos.top).toBe(136 + 6); // 142
    expect(pos.left).toBe(178);
  });

  it('calculates left and right placements correctly', () => {
    const leftPos = calculateTooltipPosition(triggerRect, tooltipRect, 'left', {
      gap: 6,
      padding: 8,
      windowWidth: 1000,
      windowHeight: 800,
    });
    expect(leftPos.placement).toBe('left');
    expect(leftPos.left).toBe(200 - 80 - 6); // 114

    const rightPos = calculateTooltipPosition(triggerRect, tooltipRect, 'right', {
      gap: 6,
      padding: 8,
      windowWidth: 1000,
      windowHeight: 800,
    });
    expect(rightPos.placement).toBe('right');
    expect(rightPos.left).toBe(236 + 6); // 242
  });

  it('auto-flips to bottom when top exceeds viewport top padding', () => {
    const nearTopTrigger = { ...triggerRect, top: 10, bottom: 46 };
    const pos = calculateTooltipPosition(nearTopTrigger, tooltipRect, 'top', {
      gap: 6,
      padding: 8,
      windowWidth: 1000,
      windowHeight: 800,
    });
    expect(pos.placement).toBe('bottom');
  });

  it('clamps left position within viewport boundaries', () => {
    const nearEdgeTrigger = { ...triggerRect, left: 2, right: 38 };
    const pos = calculateTooltipPosition(nearEdgeTrigger, tooltipRect, 'top', {
      gap: 6,
      padding: 8,
      windowWidth: 1000,
      windowHeight: 800,
    });
    expect(pos.left).toBeGreaterThanOrEqual(8);
  });
});

/** A real mouse fires pointer events and then the compatibility mouse events. */
const hover = (el: Element) => {
  fireEvent.pointerEnter(el, { pointerType: 'mouse' });
  fireEvent.mouseEnter(el);
};
const unhover = (el: Element) => {
  fireEvent.pointerLeave(el, { pointerType: 'mouse' });
  fireEvent.mouseLeave(el);
};

describe('Tooltip Component', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not display tooltip initially', () => {
    render(
      <Tooltip content="Tooltip microcopy">
        <button type="button">Trigger</button>
      </Tooltip>,
    );

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows tooltip on hover after intent delay and hides on leave', () => {
    render(
      <Tooltip content="Tooltip microcopy" delay={200}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });

    hover(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(200);
    });

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toBeInTheDocument();
    expect(tooltip).toHaveTextContent('Tooltip microcopy');
    expect(button).toHaveAttribute('aria-describedby', tooltip.id);

    act(() => {
      unhover(button);
      vi.advanceTimersByTime(100);
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(button).not.toHaveAttribute('aria-describedby');
  });

  it('shows tooltip immediately on keyboard focus and closes on blur', () => {
    render(
      <Tooltip content="Focused tooltip">
        <button type="button">Trigger</button>
      </Tooltip>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });

    fireEvent.focus(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.blur(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('hides tooltip and stops event propagation when Escape key is pressed while visible', () => {
    const parentKeyDown = vi.fn();

    render(
      <div onKeyDown={parentKeyDown}>
        <Tooltip content="Escapable tooltip">
          <button type="button">Trigger</button>
        </Tooltip>
      </div>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });

    fireEvent.focus(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it('allows Escape key event to bubble normally when tooltip is not visible', () => {
    const parentKeyDown = vi.fn();

    render(
      <div onKeyDown={parentKeyDown}>
        <Tooltip content="Escapable tooltip">
          <button type="button">Trigger</button>
        </Tooltip>
      </div>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.keyDown(button, { key: 'Escape' });
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
  });

  it('does not show when disabled is true', () => {
    render(
      <Tooltip content="Disabled tooltip" disabled>
        <button type="button">Trigger</button>
      </Tooltip>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });

    fireEvent.focus(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('preserves and appends to existing aria-describedby', () => {
    render(
      <Tooltip content="Helper info">
        <button type="button" aria-describedby="existing-error">
          Trigger
        </button>
      </Tooltip>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });
    expect(button).toHaveAttribute('aria-describedby', 'existing-error');

    fireEvent.focus(button);
    const describedBy = button.getAttribute('aria-describedby');
    expect(describedBy).toContain('existing-error');
    expect(describedBy).toMatch(/^existing-error\s+\S+$/);
  });

  it('suppresses open tooltip when disabled prop changes dynamically', () => {
    const { rerender } = render(
      <Tooltip content="Dynamic disabled" disabled={false}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );

    const button = screen.getByRole('button', { name: /trigger/i });
    fireEvent.focus(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    rerender(
      <Tooltip content="Dynamic disabled" disabled={true}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('puts no fixed data-testid on the trigger wrapper or the tooltip (R-BLK-9)', () => {
    const { container } = render(
      <Tooltip content="Hint" delay={0}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    act(() => {
      hover(screen.getByRole('button', { name: 'Trigger' }));
    });

    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    expect(container.querySelector('[data-testid]')).toBeNull();
    expect(screen.getByRole('tooltip')).not.toHaveAttribute('data-testid');
  });

  it('keeps tooltip open when pointer moves from trigger to tooltip', () => {
    render(
      <Tooltip content="Hoverable content" delay={0}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );

    const wrapper = screen.getByRole('button', { name: 'Trigger' });
    act(() => {
      hover(wrapper);
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    // Mouse leaves trigger but enters tooltip
    act(() => {
      unhover(wrapper);
    });
    const portal = screen.getByRole('tooltip');
    act(() => {
      fireEvent.mouseEnter(portal);
      vi.advanceTimersByTime(150);
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    // Mouse leaves tooltip
    act(() => {
      fireEvent.mouseLeave(portal);
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('preserves child element ref when wrapped in Tooltip', () => {
    const triggerRef = createRef<HTMLButtonElement>();

    render(
      <Tooltip content="Ref tooltip">
        <button ref={triggerRef} type="button">
          Trigger
        </button>
      </Tooltip>,
    );

    expect(triggerRef.current).toBeInstanceOf(HTMLButtonElement);
  });
});

describe('Tooltip, part B (R-TOP-6)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it('exports the two delays as constants', () => {
    expect(TOOLTIP_OPEN_DELAY_MS).toBe(250);
    expect(TOOLTIP_CLOSE_DELAY_MS).toBe(100);
  });

  it('opens after the shared open delay by default and closes after the shared close delay', () => {
    render(
      <Tooltip content="Hint">
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Trigger' });

    hover(button);
    advance(TOOLTIP_OPEN_DELAY_MS - 1);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    advance(1);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    unhover(button);
    advance(TOOLTIP_CLOSE_DELAY_MS - 1);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    advance(1);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('ignores a touch pointer: no tooltip on pointerenter, pointerdown, touchstart or the compat mouse events', () => {
    render(
      <Tooltip content="Hint" delay={0}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Trigger' });

    fireEvent.pointerEnter(button, { pointerType: 'touch' });
    fireEvent.pointerDown(button, { pointerType: 'touch' });
    fireEvent.touchStart(button);
    fireEvent.mouseEnter(button);
    advance(1000);

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens for a mouse pointer after an earlier touch interaction', () => {
    render(
      <Tooltip content="Hint" delay={0}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Trigger' });

    fireEvent.pointerEnter(button, { pointerType: 'touch' });
    unhover(button);
    advance(1000);
    hover(button);
    advance(TOOLTIP_OPEN_DELAY_MS);

    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('renders the child directly, with no wrapper element around it', () => {
    const { container } = render(
      <Tooltip content="Hint">
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Trigger' });

    expect(container.firstElementChild).toBe(button);
    expect(container.querySelector('span')).toBeNull();
  });

  it('puts aria-describedby on the child only while the tooltip is open', () => {
    render(
      <Tooltip content="Hint">
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Trigger' });
    expect(button).not.toHaveAttribute('aria-describedby');

    act(() => {
      button.focus();
    });
    expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
  });

  it('keeps the handlers and ref the child already has', () => {
    const onFocus = vi.fn();
    const onMouseEnter = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <Tooltip content="Hint">
        <button ref={ref} type="button" onFocus={onFocus} onMouseEnter={onMouseEnter}>
          Trigger
        </button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Trigger' });

    fireEvent.focus(button);
    fireEvent.mouseEnter(button);

    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(button);
  });

  it('renders a non-element child as it is and does not crash', () => {
    render(<Tooltip content="Hint">{'plain text' as unknown as ReactElement}</Tooltip>);
    expect(screen.getByText('plain text')).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('renders into document.body when no modal is open', () => {
    render(
      <Tooltip content="Hint" delay={0}>
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    act(() => {
      screen.getByRole('button', { name: 'Trigger' }).focus();
    });
    expect(screen.getByRole('tooltip').parentElement).toBe(document.body);
  });

  it('renders inside the open Modal dialog, from outside its React tree', () => {
    render(
      <>
        <Modal title="Host" onClose={vi.fn()} />
        <Tooltip content="Hint" delay={0}>
          <button type="button">Trigger</button>
        </Tooltip>
      </>,
    );
    act(() => {
      screen.getByRole('button', { name: 'Trigger' }).focus();
    });
    expect(document.querySelector('dialog')).toContainElement(screen.getByRole('tooltip'));
  });
});
