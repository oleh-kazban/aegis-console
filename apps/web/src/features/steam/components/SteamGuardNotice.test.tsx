import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  type Bus,
  challenge,
  createBus,
  guardWrapper,
} from '../hooks/__fixtures__/steam-guard-harness';

import { SteamGuardNotice } from './SteamGuardNotice';

describe('SteamGuardNotice', () => {
  let bus: Bus;

  beforeEach(() => {
    bus = createBus();
  });

  const renderNotice = () => {
    const Wrapper = guardWrapper(bus);
    return render(
      <Wrapper>
        <SteamGuardNotice />
      </Wrapper>,
    );
  };

  it('renders nothing without a challenge', () => {
    const { container } = renderNotice();

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing outside a provider', () => {
    const { container } = render(<SteamGuardNotice />);

    expect(container).toBeEmptyDOMElement();
  });

  it('announces the code request in a status region with an Enter code button (NFR-1)', () => {
    renderNotice();
    bus.emit('steam.auth.challenge', challenge());

    const notice = screen.getByRole('status');
    expect(within(notice).getByText('Steam Guard Verification')).toBeInTheDocument();
    expect(within(notice).getByRole('button', { name: 'Enter code' })).toBeInTheDocument();
  });

  it('cannot be dismissed: it has no close button (D-2)', () => {
    renderNotice();
    bus.emit('steam.auth.challenge', challenge());

    expect(within(screen.getByRole('status')).getAllByRole('button')).toHaveLength(1);
  });

  it('opens the code dialog when the button is activated by mouse (AC-2)', () => {
    renderNotice();
    bus.emit('steam.auth.challenge', challenge());

    fireEvent.click(screen.getByRole('button', { name: 'Enter code' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('is reachable by keyboard: the button is focusable and a native button (AC-2, NFR-1)', () => {
    renderNotice();
    bus.emit('steam.auth.challenge', challenge());
    const button = screen.getByRole('button', { name: 'Enter code' });

    button.focus();

    expect(button).toHaveFocus();
    expect(button.tagName).toBe('BUTTON');
    expect(button).not.toHaveAttribute('tabindex', '-1');
  });

  it('uses the push wording and a View action for a push challenge (AC-11)', () => {
    renderNotice();
    bus.emit('steam.auth.challenge', challenge({ type: 'MOBILE_PUSH' }));

    const notice = screen.getByRole('status');
    expect(within(notice).getByText('Steam Guard Confirmation')).toBeInTheDocument();
    expect(within(notice).getByRole('button', { name: 'View' })).toBeInTheDocument();
    expect(within(notice).queryByText('Steam Guard Verification')).not.toBeInTheDocument();
  });

  it('disappears when the challenge ends', () => {
    renderNotice();
    bus.emit('steam.auth.challenge', challenge());

    bus.emit('steam.auth.status', { status: 'AUTHENTICATED' });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
