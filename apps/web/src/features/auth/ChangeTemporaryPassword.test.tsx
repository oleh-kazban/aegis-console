import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import { authStorage } from './auth.storage';
import { AuthProvider } from './AuthProvider';
import { ChangeTemporaryPassword } from './ChangeTemporaryPassword';

const navigate = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ invalidate: vi.fn().mockResolvedValue(undefined) }),
  useBlocker: () => ({ status: 'idle' }),
}));

vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const TEMPORARY = 'Temp-Pass-123!';
const OWN = 'My-Own-Pass-42!';

function renderScreen() {
  authStorage.set(
    { id: 'u1', username: 'helper', email: '', role: 'admin', mustChangePassword: true },
    false,
  );
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ChangeTemporaryPassword />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = (current: string, next: string, confirm = next) => {
  type('Temporary password', current);
  type('New password', next);
  type('Confirm new password', confirm);
  fireEvent.click(screen.getByRole('button', { name: 'Set password and continue' }));
};

describe('Change temporary password screen (AC-8, AC-10)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the strength check, updating as the user types, and focuses the first field', () => {
    renderScreen();

    expect(screen.getByText('Password Strength')).toBeInTheDocument();
    expect(screen.getByLabelText('Temporary password')).toHaveFocus();

    type('New password', OWN);

    expect(screen.getByText('Strong')).toBeInTheDocument();
  });

  it.each([
    {
      name: 'an empty temporary password',
      current: '',
      next: OWN,
      confirm: OWN,
      message: 'Temporary password is required',
    },
    {
      name: 'an unchanged password',
      current: TEMPORARY,
      next: TEMPORARY,
      confirm: TEMPORARY,
      message: 'The new password must differ from the temporary one',
    },
    {
      name: 'a mismatch',
      current: TEMPORARY,
      next: OWN,
      confirm: `${OWN}x`,
      message: 'Passwords do not match',
    },
  ])('shows $name inline without a request', ({ current, next, confirm, message }) => {
    const change = vi.spyOn(apiClient.profile, 'changePassword');
    renderScreen();

    submit(current, next, confirm);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();
  });

  it('does not send a password that breaks the rule', () => {
    const change = vi.spyOn(apiClient.profile, 'changePassword');
    renderScreen();

    submit(TEMPORARY, 'short');

    expect(screen.getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true');
    expect(change).not.toHaveBeenCalled();
  });

  it('shows a wrong temporary password under its field, keeps the flag and raises no toast', async () => {
    vi.spyOn(apiClient.profile, 'changePassword').mockRejectedValue(
      new ApiError('wrong', 400, {
        errorCode: 'AUTH_PASSWORD_MISMATCH',
        fieldErrors: { currentPassword: { code: 'AUTH_PASSWORD_MISMATCH', message: 'wrong' } },
      }),
    );
    renderScreen();

    submit('Wrong-Pass-9!', OWN);

    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();
    expect(showToast.error).not.toHaveBeenCalled();
    expect(authStorage.get()?.mustChangePassword).toBe(true);
  });

  it('raises a red toast on another failure and keeps the typed values', async () => {
    vi.spyOn(apiClient.profile, 'changePassword').mockRejectedValue(new Error('offline'));
    renderScreen();

    submit(TEMPORARY, OWN);

    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('New password')).toHaveValue(OWN);
  });

  it('clears the flag and raises a green toast on success', async () => {
    vi.spyOn(apiClient.profile, 'changePassword').mockResolvedValue({
      success: true,
      message: 'ok',
    });
    renderScreen();

    submit(TEMPORARY, OWN);

    await waitFor(() => expect(authStorage.get()?.mustChangePassword).toBe(false));
    expect(showToast.success).toHaveBeenCalledTimes(1);
  });

  it('signs out to the sign-in page', async () => {
    const logout = vi.spyOn(apiClient.auth, 'logout').mockResolvedValue(undefined);
    renderScreen();
    type('New password', 'typed');

    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/sign-in', replace: true }));
    expect(logout).toHaveBeenCalled();
    expect(authStorage.get()).toBeNull();
  });

  it('shows no strength bar for the temporary (current) password (AC-4)', () => {
    renderScreen();

    type('Temporary password', TEMPORARY);

    expect(screen.getAllByText('Password Strength')).toHaveLength(1);
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });
});
