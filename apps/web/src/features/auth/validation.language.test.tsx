import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { SetupForm } from './components/SetupForm';
import { SignInForm } from './components/SignInForm';
import { authStorage } from './auth.storage';
import { AuthProvider } from './AuthProvider';

// R-STR-4 (docs-internal/product/translations.md): client-side validation messages shown inline in the
// sign-in and setup forms come from the dictionary. Assumed keys under auth.validation.*.
// Fields are found by id, so the test does not depend on translated labels.

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useRouter: () => ({ invalidate: vi.fn() }),
  useSearch: () => ({}),
}));

const WAIT = { timeout: 1000 };

const UK_AUTH = {
  auth: {
    validation: {
      usernameOrEmailRequired: 'Вкажіть імʼя користувача або email',
      invalidEmail: 'Вкажіть коректну email-адресу',
      passwordRequired: 'Вкажіть пароль',
      usernameRequired: 'Вкажіть імʼя користувача',
      passwordsDoNotMatch: 'Паролі не збігаються',
    },
  },
};

afterEach(async () => {
  await act(async () => {
    await restoreEnglish();
  });
});

async function inUkrainian() {
  await act(async () => {
    await switchToUkrainianTestBundle(UK_AUTH);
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

describe('SignInForm validation language (R-STR-4)', () => {
  const renderSignIn = () =>
    render(
      <AuthProvider>
        <SignInForm />
      </AuthProvider>,
    );

  it('shows the dictionary text for empty username and password', async () => {
    await inUkrainian();
    const { container } = renderSignIn();

    submit(container);

    expect(
      await screen.findByText('Вкажіть імʼя користувача або email', {}, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText('Вкажіть пароль')).toBeInTheDocument();
    expect(screen.queryByText('Password is required')).not.toBeInTheDocument();
  });

  it('shows the dictionary text for a malformed email', async () => {
    await inUkrainian();
    const { container } = renderSignIn();

    fireEvent.change(field('username'), { target: { value: 'invalid-email@' } });
    fireEvent.change(field('password'), { target: { value: 'ValidPassword123' } });
    submit(container);

    expect(await screen.findByText('Вкажіть коректну email-адресу', {}, WAIT)).toBeInTheDocument();
  });
});

describe('SetupForm validation language (R-STR-4)', () => {
  const renderSetup = () => {
    authStorage.set(
      { id: 'usr-setup', username: 'setup-1a2b3c4d5e6f', email: '', role: 'setup' },
      false,
      { accessToken: 'setup-access-token', refreshToken: 'setup-refresh-token' },
    );
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    return render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SetupForm />
        </AuthProvider>
      </QueryClientProvider>,
    );
  };

  it('shows the dictionary text for an empty username and password', async () => {
    await inUkrainian();
    const { container } = renderSetup();

    submit(container);

    expect(await screen.findByText('Вкажіть імʼя користувача', {}, WAIT)).toBeInTheDocument();
    expect(screen.getByText('Вкажіть пароль')).toBeInTheDocument();
  });

  it('shows the dictionary text when the passwords differ', async () => {
    await inUkrainian();
    const { container } = renderSetup();

    fireEvent.change(field('setup-username'), { target: { value: 'owner' } });
    fireEvent.change(field('setup-password'), { target: { value: 'Str0ng!Pass1' } });
    fireEvent.change(field('setup-confirm-password'), { target: { value: 'Str0ng!Pass2' } });
    submit(container);

    expect(await screen.findByText('Паролі не збігаються', {}, WAIT)).toBeInTheDocument();
  });
});
