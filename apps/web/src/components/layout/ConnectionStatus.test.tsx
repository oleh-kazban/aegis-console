import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RealtimeStateContext } from '@aegis/web/core';

import { ConnectionStatus } from './ConnectionStatus';

type State = 'connecting' | 'open' | 'reconnecting' | 'closed';

function renderStatus(state: State) {
  return render(
    <RealtimeStateContext.Provider value={state}>
      <ConnectionStatus />
    </RealtimeStateContext.Provider>,
  );
}

function pass(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('ConnectionStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps an empty polite status region mounted while the connection is open', () => {
    renderStatus('open');
    pass(5000);

    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveClass('shrink-0');
  });

  it('shows nothing during the first connect', () => {
    renderStatus('connecting');
    pass(5000);

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows nothing before 2 seconds of reconnecting', () => {
    renderStatus('reconnecting');
    pass(1999);

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows "Reconnecting…" with a spinning icon after 2 seconds', () => {
    renderStatus('reconnecting');
    pass(2000);

    const region = screen.getByRole('status');
    const pill = region.firstElementChild as HTMLElement;
    expect(region).toHaveTextContent('Reconnecting…');
    expect(pill).toHaveAttribute('title', 'Reconnecting…');
    expect(pill).toHaveClass('h-9', 'rounded-lg', 'border', 'text-xs', 'font-medium');
    const icon = pill.querySelector('svg') as SVGElement;
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.getAttribute('class')).toContain('lucide-refresh-cw');
    expect(icon.getAttribute('class')).toContain('animate-spin');
    expect(icon.getAttribute('class')).toContain('motion-reduce:animate-none');
  });

  it('shows "Connection lost" with a static offline icon after 2 seconds when closed', () => {
    renderStatus('closed');
    pass(2000);

    const region = screen.getByRole('status');
    const pill = region.firstElementChild as HTMLElement;
    expect(region).toHaveTextContent('Connection lost');
    expect(pill).toHaveAttribute('title', 'Connection lost');
    const icon = pill.querySelector('svg') as SVGElement;
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.getAttribute('class')).toContain('lucide-wifi-off');
    expect(icon.getAttribute('class')).not.toContain('animate-spin');
  });

  it('hides the label visually on a phone but keeps it for screen readers', () => {
    renderStatus('reconnecting');
    pass(2000);

    const label = screen.getByText('Reconnecting…');
    expect(label).toHaveClass('max-sm:sr-only');
  });

  it('removes the pill but keeps the region when the connection opens again', () => {
    const view = renderStatus('reconnecting');
    pass(2000);
    const region = screen.getByRole('status');

    view.rerender(
      <RealtimeStateContext.Provider value="open">
        <ConnectionStatus />
      </RealtimeStateContext.Provider>,
    );

    expect(screen.getByRole('status')).toBe(region);
    expect(region).toBeEmptyDOMElement();
  });
});
