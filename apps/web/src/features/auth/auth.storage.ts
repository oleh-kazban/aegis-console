import { localStorageDriver, sessionStorageDriver } from '@aegis/web/core/storage';

import { AUTH_STORAGE_KEY } from './auth.context';
import { type AuthUser, authUserSchema } from './auth.types';

const AUTH_TOKEN_KEY = 'dsm_access_token';
const AUTH_REFRESH_TOKEN_KEY = 'dsm_refresh_token';

export const authStorage = {
  get(): AuthUser | null {
    const raw =
      sessionStorageDriver.get<unknown>(AUTH_STORAGE_KEY, null) ??
      localStorageDriver.get<unknown>(AUTH_STORAGE_KEY, null);
    if (raw === null) {
      return null;
    }
    const parsed = authUserSchema.safeParse(raw);
    if (!parsed.success) {
      // A stored user with an unknown or missing role is discarded, not repaired.
      authStorage.clear();
      return null;
    }
    return parsed.data;
  },

  getToken(): string | null {
    return (
      sessionStorageDriver.get<string | null>(AUTH_TOKEN_KEY, null) ??
      localStorageDriver.get<string | null>(AUTH_TOKEN_KEY, null)
    );
  },

  getRefreshToken(): string | null {
    return (
      sessionStorageDriver.get<string | null>(AUTH_REFRESH_TOKEN_KEY, null) ??
      localStorageDriver.get<string | null>(AUTH_REFRESH_TOKEN_KEY, null)
    );
  },

  set(
    user: AuthUser,
    rememberMe = false,
    tokens?: { accessToken?: string; refreshToken?: string },
  ): void {
    const primary = rememberMe ? localStorageDriver : sessionStorageDriver;
    const secondary = rememberMe ? sessionStorageDriver : localStorageDriver;

    primary.set(AUTH_STORAGE_KEY, user);
    secondary.remove(AUTH_STORAGE_KEY);

    if (tokens?.accessToken) {
      primary.set(AUTH_TOKEN_KEY, tokens.accessToken);
      secondary.remove(AUTH_TOKEN_KEY);
    }
    if (tokens?.refreshToken) {
      primary.set(AUTH_REFRESH_TOKEN_KEY, tokens.refreshToken);
      secondary.remove(AUTH_REFRESH_TOKEN_KEY);
    } else {
      secondary.remove(AUTH_REFRESH_TOKEN_KEY);
    }

    // Active migration & cleanup: when session is ephemeral, purge any legacy refresh token from localStorage
    if (!rememberMe) {
      localStorageDriver.remove(AUTH_REFRESH_TOKEN_KEY);
    }
  },

  /** Rewrites the user where it already is, so a remembered session keeps its refresh token. */
  setUser(user: AuthUser): void {
    // The same store `get` reads: a tab's own session wins over a remembered one.
    const inTab = sessionStorageDriver.get(AUTH_STORAGE_KEY, null) !== null;
    (inTab ? sessionStorageDriver : localStorageDriver).set(AUTH_STORAGE_KEY, user);
  },

  setTokens(tokens: { accessToken?: string; refreshToken?: string }): void {
    const isPersistent = localStorageDriver.get(AUTH_STORAGE_KEY, null) !== null;
    const primary = isPersistent ? localStorageDriver : sessionStorageDriver;
    const secondary = isPersistent ? sessionStorageDriver : localStorageDriver;

    if (tokens.accessToken) {
      primary.set(AUTH_TOKEN_KEY, tokens.accessToken);
      secondary.remove(AUTH_TOKEN_KEY);
    }
    if (tokens.refreshToken) {
      primary.set(AUTH_REFRESH_TOKEN_KEY, tokens.refreshToken);
      secondary.remove(AUTH_REFRESH_TOKEN_KEY);
    }
  },

  clear(): void {
    localStorageDriver.remove(AUTH_STORAGE_KEY);
    sessionStorageDriver.remove(AUTH_STORAGE_KEY);
    localStorageDriver.remove(AUTH_TOKEN_KEY);
    sessionStorageDriver.remove(AUTH_TOKEN_KEY);
    localStorageDriver.remove(AUTH_REFRESH_TOKEN_KEY);
    sessionStorageDriver.remove(AUTH_REFRESH_TOKEN_KEY);
  },
};
