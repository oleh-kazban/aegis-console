import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ApiError } from '@aegis/api-client';
import { showToast } from '@aegis/ui';
import { App, AppErrorBoundary } from '@aegis/web/App';
import { notifyApiError } from '@aegis/web/core';
import { authStorage } from '@aegis/web/features/auth/auth.storage';

describe('App Root Component', () => {
  beforeEach(() => {
    authStorage.clear();
    showToast.dismiss();
  });

  it('renders root app with providers and redirects guest to sign-in view', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
    });
  });

  it('mounts global Toaster inside ThemeProvider and displays dispatched toasts (REQ-01)', async () => {
    render(<App />);

    act(() => {
      showToast.success('Global Toast Ready', 'Toast overlay mounted at application root.');
    });

    expect(await screen.findByText('Global Toast Ready')).toBeInTheDocument();
    expect(screen.getByText('Toast overlay mounted at application root.')).toBeInTheDocument();
  });

  it('renders persistent AppShell and navigation rail when authenticated without blank screen', async () => {
    authStorage.set(
      {
        id: 'usr-admin-1',
        username: 'admin',
        email: 'admin@dayz.local',
        role: 'admin',
      },
      false,
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: 'Primary Navigation' })).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    });
  });

  it('opens Server settings from the path error toast without reloading the app', async () => {
    authStorage.set(
      { id: 'usr-admin-1', username: 'admin', email: 'admin@dayz.local', role: 'admin' },
      false,
    );
    render(<App />);
    const rail = await screen.findByRole('complementary', { name: 'Primary Navigation' });

    act(() => {
      notifyApiError(
        new ApiError('x', 400, {
          statusCode: 400,
          error: 'Bad Request',
          errorCode: 'CONFIG_PATH_INVALID',
          message: 'x',
        }),
      );
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Open Server settings' }));

    await waitFor(() => expect(window.location.pathname).toBe('/settings/server'));
    expect(rail).toBeInTheDocument();
  });

  it('catches uncaught child rendering exceptions and displays RootErrorFallback', () => {
    function BrokenComponent(): never {
      throw new Error('Explosive test render failure');
    }

    render(
      <AppErrorBoundary>
        <BrokenComponent />
      </AppErrorBoundary>,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeInTheDocument();
    // The raw error text sits in the closed "Technical details" section.
    expect(screen.getByText(/Explosive test render failure/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload console/i })).toBeInTheDocument();
  });
});
