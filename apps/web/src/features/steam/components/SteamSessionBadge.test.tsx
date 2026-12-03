import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SteamSessionBadge } from './SteamSessionBadge';

describe('SteamSessionBadge', () => {
  it.each([
    ['AUTHENTICATED', 'Authenticated (Token Cached)'],
    ['CHALLENGE_REQUIRED', 'Steam Guard 2FA Pending'],
    ['EXPIRED', 'Session Expired'],
    ['UNAUTHENTICATED', 'Unauthenticated'],
    ['SOMETHING_ELSE', 'Unauthenticated'],
  ])('shows the label for %s', (status, label) => {
    render(<SteamSessionBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
