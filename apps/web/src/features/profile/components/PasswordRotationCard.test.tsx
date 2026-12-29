import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import { showToast } from '@aegis/ui';

import * as accountModule from '../../../core/account/account.mutations';

import { PasswordRotationCard } from './PasswordRotationCard';

vi.mock('@aegis/ui', async () => {
  const actual = await vi.importActual<typeof import('@aegis/ui')>('@aegis/ui');
  return {
    ...actual,
    showToast: {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
    },
  };
});

describe('PasswordRotationCard', () => {
  const mockMutate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(accountModule, 'useChangePasswordMutation').mockReturnValue({
      mutate: mockMutate,
      isPending: false,
    } as unknown as ReturnType<typeof accountModule.useChangePasswordMutation>);
  });

  it('renders all password input fields and policy notice', () => {
    render(<PasswordRotationCard />);

    expect(screen.getByText('Security & Password Rotation')).toBeInTheDocument();
    expect(screen.getByText('Session Invalidation Policy')).toBeInTheDocument();
    expect(screen.getByLabelText('Current Password')).toBeInTheDocument();
    expect(screen.getByLabelText('New Password')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm New Password')).toBeInTheDocument();
  });

  it('validates required current password and sets noValidate on form (QA-03)', () => {
    render(<PasswordRotationCard />);

    const submitBtn = screen.getByRole('button', { name: 'Rotate Credentials' });
    const form = submitBtn.closest('form')!;
    expect(form).toHaveAttribute('noValidate');

    // Inert while every field is empty (DSM-00137 A4)
    expect(submitBtn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(submitBtn);
    expect(screen.queryByText('Current password is required.')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'Str0ng!Pass1' } });
    expect(submitBtn).not.toHaveAttribute('aria-disabled');
    fireEvent.click(submitBtn);

    expect(screen.getByText('Current password is required.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current Password')).toHaveFocus();
    expect(mockMutate).not.toHaveBeenCalled();

    // Live re-validation after the failed attempt
    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'x' } });
    expect(screen.queryByText('Current password is required.')).not.toBeInTheDocument();
  });

  it('ignores rapid duplicate submit clicks while changePasswordMutation is in flight (QA-01)', () => {
    render(<PasswordRotationCard />);

    fireEvent.change(screen.getByLabelText('Current Password'), {
      target: { value: 'currentPass1!' },
    });
    fireEvent.change(screen.getByLabelText('New Password'), {
      target: { value: 'brandNewPass2@' },
    });
    fireEvent.change(screen.getByLabelText('Confirm New Password'), {
      target: { value: 'brandNewPass2@' },
    });

    const submitBtn = screen.getByRole('button', { name: 'Rotate Credentials' });
    const form = submitBtn.closest('form')!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(mockMutate).toHaveBeenCalledTimes(1);

    mockMutate.mock.calls[0][1].onSettled();
    fireEvent.submit(form);
    expect(mockMutate).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: 'minimum length of 8 characters',
      newPass: 'short1!',
      confirmPass: 'short1!',
      expectedError: 'New password must be at least 8 characters',
    },
    {
      name: 'maximum length of 64 characters',
      newPass: 'Str0ng!Pass1' + 'a'.repeat(60),
      confirmPass: 'Str0ng!Pass1' + 'a'.repeat(60),
      expectedError: 'New password must not exceed 64 characters',
    },
    {
      name: 'missing number',
      newPass: 'NoNumberPass!',
      confirmPass: 'NoNumberPass!',
      expectedError: 'Password must contain at least 1 number',
    },
    {
      name: 'missing special symbol',
      newPass: 'NoSymbolPass123',
      confirmPass: 'NoSymbolPass123',
      expectedError: 'Password must contain at least 1 special symbol',
    },
    {
      name: 'missing lowercase letter',
      newPass: 'ALLUPPER123!',
      confirmPass: 'ALLUPPER123!',
      expectedError: 'Password must contain at least 1 lowercase letter',
    },
    {
      name: 'missing uppercase letter',
      newPass: 'alllower123!',
      confirmPass: 'alllower123!',
      expectedError: 'Password must contain at least 1 uppercase letter',
    },
    {
      name: 'whitespace in password',
      newPass: 'Str0ng !Pass1',
      confirmPass: 'Str0ng !Pass1',
      expectedError: 'Whitespace is not permitted in passwords',
    },
    {
      name: 'confirmation match',
      newPass: 'Str0ng!Pass1',
      confirmPass: 'Different2@Pass',
      expectedError: 'New password and confirmation do not match.',
    },
  ])('validates new password $name', ({ newPass, confirmPass, expectedError }) => {
    render(<PasswordRotationCard />);

    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'oldPass1!' } });
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: newPass } });
    fireEvent.change(screen.getByLabelText('Confirm New Password'), {
      target: { value: confirmPass },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Rotate Credentials' }));

    expect(screen.getByText(expectedError)).toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('displays real-time inline error on confirm input when mismatching and clears when matched', () => {
    render(<PasswordRotationCard />);

    const newInput = screen.getByLabelText('New Password');
    const confirmInput = screen.getByLabelText('Confirm New Password');

    fireEvent.change(newInput, { target: { value: 'Str0ng!Pass1' } });
    fireEvent.change(confirmInput, { target: { value: 'Different2@Pass' } });

    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();

    fireEvent.change(confirmInput, { target: { value: 'Str0ng!Pass1' } });
    expect(screen.queryByText('Passwords do not match')).not.toBeInTheDocument();
  });

  it('submits valid rotation and resets inputs on success', () => {
    render(<PasswordRotationCard />);

    const currentInput = screen.getByLabelText('Current Password');
    const newInput = screen.getByLabelText('New Password');
    const confirmInput = screen.getByLabelText('Confirm New Password');

    fireEvent.change(currentInput, { target: { value: 'currentPass1!' } });
    fireEvent.change(newInput, { target: { value: 'brandNewPass2@' } });
    fireEvent.change(confirmInput, { target: { value: 'brandNewPass2@' } });

    fireEvent.click(screen.getByRole('button', { name: 'Rotate Credentials' }));

    expect(mockMutate).toHaveBeenCalledWith(
      {
        currentPassword: 'currentPass1!',
        newPassword: 'brandNewPass2@',
        confirmPassword: 'brandNewPass2@',
      },
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );

    const options = mockMutate.mock.calls[0][1];
    act(() => {
      options.onSuccess();
    });

    expect(showToast.success).toHaveBeenCalledWith(
      'Password Rotated',
      'Your password was updated and all other active sessions have been invalidated.',
      undefined,
    );
    expect(currentInput).toHaveValue('');
    expect(newInput).toHaveValue('');
    expect(confirmInput).toHaveValue('');
  });

  it('highlights the current password field with no error toast when the server rejects it, and toasts a non-field failure', () => {
    render(<PasswordRotationCard />);

    fireEvent.change(screen.getByLabelText('Current Password'), {
      target: { value: 'wrongPass1!' },
    });
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: 'validPass1!' } });
    fireEvent.change(screen.getByLabelText('Confirm New Password'), {
      target: { value: 'validPass1!' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Rotate Credentials' }));

    const options = mockMutate.mock.calls[0][1];
    act(() => {
      options.onError(
        new ApiError('Current password does not match', 400, {
          statusCode: 400,
          error: 'Bad Request',
          errorCode: 'AUTH_PASSWORD_MISMATCH',
          message: 'Current password does not match',
          fieldErrors: {
            currentPassword: {
              code: 'AUTH_PASSWORD_MISMATCH',
              message: 'Current password does not match',
            },
          },
        }),
      );
    });

    expect(screen.getByText('Current password is incorrect.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current Password')).toHaveAttribute('aria-invalid', 'true');
    expect(showToast.error).not.toHaveBeenCalled();

    // Editing the highlighted field clears its error
    fireEvent.change(screen.getByLabelText('Current Password'), {
      target: { value: 'otherPass1!' },
    });
    expect(screen.queryByText('Current password is incorrect.')).not.toBeInTheDocument();

    // Non-API error -> toast with its message
    act(() => {
      options.onError(new Error('Network error'));
    });
    expect(showToast.error).toHaveBeenLastCalledWith(
      'Password Rotation Failed',
      'Network error',
      undefined,
    );
  });

  it('shows the rate-limit message in a red toast and changes nothing else on a 429 (R-WEB-2)', () => {
    render(<PasswordRotationCard />);
    const currentInput = screen.getByLabelText('Current Password');
    const newInput = screen.getByLabelText('New Password');
    const confirmInput = screen.getByLabelText('Confirm New Password');
    fireEvent.change(currentInput, { target: { value: 'currentPass1!' } });
    fireEvent.change(newInput, { target: { value: 'brandNewPass2@' } });
    fireEvent.change(confirmInput, { target: { value: 'brandNewPass2@' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rotate Credentials' }));
    const options = mockMutate.mock.calls[0][1];

    act(() => {
      options.onError(
        new ApiError('Rate limit exceeded, retry in 1 minute', 429, {
          statusCode: 429,
          error: 'Too Many Requests',
          errorCode: 'AUTH_RATE_LIMIT_EXCEEDED',
          message: 'Rate limit exceeded, retry in 1 minute',
        }),
      );
    });

    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(showToast.error).toHaveBeenCalledWith(
      'Too Many Requests',
      'Too many attempts detected. Please wait a moment before trying again.',
      undefined,
    );
    expect(showToast.success).not.toHaveBeenCalled();
    expect(currentInput).toHaveValue('currentPass1!');
    expect(newInput).toHaveValue('brandNewPass2@');
    expect(confirmInput).toHaveValue('brandNewPass2@');
    expect(currentInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(newInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(confirmInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Current password is incorrect.')).not.toBeInTheDocument();
  });

  it('shows no strength bar for the current password (AC-4)', () => {
    render(<PasswordRotationCard />);

    fireEvent.change(screen.getByLabelText('Current Password'), { target: { value: 'abc' } });

    expect(screen.getAllByText('Password Strength')).toHaveLength(1);
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });
});
