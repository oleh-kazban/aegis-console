import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { apiClient, ApiError } from '@aegis/api-client';
import type { SignInResponseDto } from '@aegis/api-contracts';

import { applyLanguage } from '../../core/i18n';
import {
  clearAllNotificationHistories,
  clearNotifications,
} from '../../core/notifications/notification.storage';
import { useNotificationStore } from '../../core/notifications/notification.store';
import { queryClient } from '../../core/query/query-client';

import { AuthContext } from './auth.context';
import { authStorage } from './auth.storage';
import type { AuthContextValue, AuthUser, SignInCredentials } from './auth.types';

// Synchronous token hydration at module load to prevent unauthenticated initial queries on page reload
const initialStoredToken = authStorage.getToken();
if (initialStoredToken) {
  apiClient.client.setToken(initialStoredToken);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Ensure token is synced synchronously prior to mounting child queries
  const currentToken = authStorage.getToken();
  if (currentToken && apiClient.client.getToken() !== currentToken) {
    apiClient.client.setToken(currentToken);
  }

  const [user, setUser] = useState<AuthUser | null>(() => {
    const stored = authStorage.get();
    if (!stored) clearAllNotificationHistories();
    return stored;
  });

  const clearLocalSession = () => {
    const userId = authStorage.get()?.id;
    useNotificationStore.getState().reset();
    if (userId) clearNotifications(userId);
    apiClient.client.setToken(null);
    authStorage.clear();
    // The next account on this browser must not see this one's cached data.
    queryClient.clear();
    setUser(null);
  };

  /** A new access token, or null. Only a 401 from the server ends the local session. */
  const refreshSession = async (): Promise<string | null> => {
    const refreshToken = authStorage.getRefreshToken();
    if (!refreshToken) {
      clearLocalSession();
      return null;
    }

    try {
      const response = await apiClient.auth.refresh({ refreshToken });
      apiClient.client.setToken(response.accessToken);
      authStorage.setTokens({
        accessToken: response.accessToken,
        refreshToken: response.refreshToken,
      });
      return response.accessToken;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearLocalSession();
      }
      return null;
    }
  };

  /** Ends the server session, then the local one; a failed call never blocks the sign-out. */
  const logout = async () => {
    try {
      try {
        await apiClient.auth.logout();
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
        // The access token expired: refresh once and repeat once.
        // Calls refreshSession directly, bypassing the http client's refresh dedup; the server's 60 s grace window absorbs a concurrent refresh with the same token.
        if (await refreshSession()) await apiClient.auth.logout();
      }
    } catch {
      // The server session expires on its own; the operator is signed out here regardless.
    } finally {
      clearLocalSession();
    }
  };

  const updateUser = (patch: Partial<AuthUser>) => {
    setUser(prev => {
      if (!prev) return null;
      const updated = { ...prev, ...patch };
      authStorage.setUser(updated);
      return updated;
    });
  };

  const storeSession = (response: SignInResponseDto, rememberMe: boolean) => {
    const authenticatedUser: AuthUser = {
      id: response.user.id,
      username: response.user.username,
      displayName: response.user.displayName,
      email: response.user.email ?? '',
      role: response.user.role,
      mustChangePassword: response.user.mustChangePassword,
    };

    apiClient.client.setToken(response.accessToken);
    authStorage.set(authenticatedUser, rememberMe, {
      accessToken: response.accessToken,
      refreshToken: response.refreshToken,
    });
    useNotificationStore.getState().hydrate(authenticatedUser.id);
    setUser(authenticatedUser);
  };

  const login = async (credentials: SignInCredentials) => {
    const response = await apiClient.auth.login({
      usernameOrEmail: credentials.usernameOrEmail,
      password: credentials.password,
      rememberMe: credentials.rememberMe,
    });
    // A setup session never outlives the tab, whatever "Remember me" says.
    const remember = response.user.role !== 'setup' && (credentials.rememberMe ?? false);
    storeSession(response, remember);
  };

  const adoptSession = (response: SignInResponseDto) => {
    storeSession(response, false);
  };

  const userId = user?.id;
  useEffect(() => {
    if (userId) useNotificationStore.getState().hydrate(userId);
  }, [userId]);

  // R-LNG-4: the profile language wins once signed in; a failed load keeps the language in use.
  // A setup session and a temporary password have no profile (403), so they are skipped.
  const hasNoProfile = user?.role === 'setup' || Boolean(user?.mustChangePassword);
  useEffect(() => {
    if (!userId || hasNoProfile) return;
    let active = true;
    apiClient.profile
      .get()
      .then(profile => {
        if (active && profile.locale) return applyLanguage(profile.locale);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId, hasNoProfile]);

  useEffect(() => {
    const existingToken = authStorage.getToken();
    if (existingToken) {
      apiClient.client.setToken(existingToken);
    }

    apiClient.client.setOnRefreshToken(refreshSession);

    return () => {
      apiClient.client.setOnRefreshToken(null);
    };
    // refreshSession only uses stable setters and module singletons.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: !!user,
      login,
      logout,
      adoptSession,
      updateUser,
    }),
    // login and adoptSession only use stable setters; the memo follows the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
