import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { UserProfileDto } from '@aegis/api-contracts';
import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import * as accountModule from '../../../core/account/account.mutations';
import * as mutationsModule from '../api/profile.mutations';

import { PasswordRotationCard } from './PasswordRotationCard';
import { ProfileIdentityCard } from './ProfileIdentityCard';

// R-STR-4 (docs-internal/product/translations.md): client-side validation messages shown inline in the
// profile forms come from the dictionary. Assumed keys under profile.validation.*.
// Fields are found by id, so the test does not depend on translated labels.

const UK_PROFILE = {
  profile: {
    validation: {
      invalidEmail: 'Вкажіть коректну email-адресу',
      currentPasswordRequired: 'Вкажіть поточний пароль.',
      passwordsDoNotMatch: 'Новий пароль і підтвердження не збігаються.',
    },
  },
};

const PROFILE: UserProfileDto = {
  id: 'user-admin-1',
  username: 'admin',
  displayName: 'Commander Kovac',
  email: 'kovac@dayz.local',
  role: 'admin',
  timezone: 'Europe/Berlin',
  timeFormat: '24h',
  createdAt: '2026-11-01T12:00:00.000Z',
};

const mutate = vi.fn();

beforeEach(() => {
  const mutation = { mutate, isPending: false };
  vi.spyOn(mutationsModule, 'useUpdateProfileMutation').mockReturnValue(
    mutation as unknown as ReturnType<typeof mutationsModule.useUpdateProfileMutation>,
  );
  vi.spyOn(accountModule, 'useChangePasswordMutation').mockReturnValue(
    mutation as unknown as ReturnType<typeof accountModule.useChangePasswordMutation>,
  );
});

// Unmount before switching back, and restore the mocks last, so a mounted card never
// re-renders with the real hooks.
afterEach(async () => {
  cleanup();
  await act(async () => {
    await restoreEnglish();
  });
  vi.restoreAllMocks();
});

async function inUkrainian() {
  await act(async () => {
    await switchToUkrainianTestBundle(UK_PROFILE);
  });
}

function field(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`No element with id ${id}`);
  return element;
}

function submit(container: HTMLElement) {
  const button = container.querySelector('button[type="submit"]');
  if (!button) throw new Error('No submit button');
  fireEvent.click(button);
}

describe('ProfileIdentityCard validation language (R-STR-4)', () => {
  it('shows the dictionary text for an invalid email', async () => {
    await inUkrainian();
    const { container } = render(<ProfileIdentityCard profile={PROFILE} />);

    fireEvent.change(field('operator-email'), { target: { value: 'not-an-email' } });
    submit(container);

    expect(screen.getByText('Вкажіть коректну email-адресу')).toBeInTheDocument();
    expect(screen.queryByText('Please enter a valid email address')).not.toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });
});

describe('PasswordRotationCard validation language (R-STR-4)', () => {
  it('shows the dictionary text for a missing current password', async () => {
    await inUkrainian();
    const { container } = render(<PasswordRotationCard />);

    fireEvent.change(field('new-password-input'), { target: { value: 'Str0ng!Pass1' } });
    submit(container);

    expect(screen.getByText('Вкажіть поточний пароль.')).toBeInTheDocument();
  });

  it('shows the dictionary text when the confirmation differs', async () => {
    await inUkrainian();
    const { container } = render(<PasswordRotationCard />);

    fireEvent.change(field('current-password-input'), { target: { value: 'old-pass' } });
    fireEvent.change(field('new-password-input'), { target: { value: 'Str0ng!Pass1' } });
    fireEvent.change(field('confirm-password-input'), { target: { value: 'Different2@Pass' } });
    submit(container);

    expect(screen.getByText('Новий пароль і підтвердження не збігаються.')).toBeInTheDocument();
  });
});
