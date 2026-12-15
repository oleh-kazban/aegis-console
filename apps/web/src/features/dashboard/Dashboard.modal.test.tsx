import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useActiveServer } from '@aegis/web/core';

import { AuthContext } from '../auth/auth.context';

import { Dashboard } from './Dashboard';

vi.mock('@aegis/web/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/web/core')>()),
  useActiveServer: vi.fn(),
}));

vi.mock('../server-settings', () => ({
  CreateServerModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <button type="button" onClick={onClose}>
        close create modal
      </button>
    ) : null,
}));

describe('Dashboard create-server modal', () => {
  it('closes the create-server modal again', () => {
    vi.mocked(useActiveServer).mockReturnValue({
      servers: [],
      activeServer: null,
      activeServerId: null,
      setActiveServerId: vi.fn(),
      isLoading: false,
      error: null,
    });

    render(
      <AuthContext.Provider
        value={{
          user: { id: 'u', username: 'admin', email: 'a@b.c', role: 'admin' },
          isAuthenticated: true,
          login: vi.fn(),
          logout: vi.fn(),
          adoptSession: vi.fn(),
        }}
      >
        <Dashboard />
      </AuthContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /add dayz server/i }));

    fireEvent.click(screen.getByRole('button', { name: 'close create modal' }));

    expect(screen.queryByRole('button', { name: 'close create modal' })).not.toBeInTheDocument();
  });
});
