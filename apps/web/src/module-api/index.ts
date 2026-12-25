/** `@aegis/module-api/web`: everything a module's web part may use from core. */
import { apiClient, type HttpClient } from '@aegis/api-client';

// Direct file paths only: the core and component barrels reach the module list (import cycle).
export { EmptyServersState } from '../components/layout/EmptyServersState';
export { PageContainer } from '../components/layout/PageContainer';
export { resolveApiErrorMessage } from '../core/i18n/i18n';
export { moduleQueryKey } from '../core/modules/module-query-key';
export { defineMessages, type ModulePageDef, type ModuleWeb } from '../core/modules/module-web';
export { notifyApiError, notifyError, notifySuccess } from '../core/notifications/notify';
export { useActiveServer } from '../core/server/useActiveServer';
export { ApiError } from '@aegis/api-client';

/** The signed-in HTTP client without its token, `setToken` and `buildUrl`. */
export type ModuleApiClient = Pick<
  HttpClient,
  'get' | 'post' | 'put' | 'patch' | 'delete' | 'postBinary' | 'getBlob'
>;

const { client } = apiClient;

/** Refuses another origin, so the bearer token never leaves this one. */
function sameOrigin<M extends (endpoint: string, ...rest: never[]) => Promise<unknown>>(
  method: M,
): M {
  return ((endpoint: string, ...rest: never[]) =>
    new URL(endpoint, location.origin).origin === location.origin
      ? method(endpoint, ...rest)
      : Promise.reject(new Error(`Module requests must stay on this origin: "${endpoint}".`))) as M;
}

export const api: ModuleApiClient = {
  get: sameOrigin(client.get.bind(client)),
  post: sameOrigin(client.post.bind(client)),
  put: sameOrigin(client.put.bind(client)),
  patch: sameOrigin(client.patch.bind(client)),
  delete: sameOrigin(client.delete.bind(client)),
  postBinary: sameOrigin(client.postBinary.bind(client)),
  getBlob: sameOrigin(client.getBlob.bind(client)),
};
