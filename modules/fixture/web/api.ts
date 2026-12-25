import { z } from 'zod';

import type { ModuleApiClient } from '@aegis/module-api/web';

import { fixtureItemsSchema, fixtureNameSchema, fixtureSummarySchema } from '../contracts';

const BASE = '/api/v1/modules/fixture';

export function createFixtureApi(client: ModuleApiClient) {
  return {
    list: () => client.get(`${BASE}/items`, fixtureItemsSchema),
    add: () => client.post(`${BASE}/items`, fixtureItemsSchema),
    remove: (id: string) => client.delete(`${BASE}/items/${id}`, z.void()),
    upload: (file: Blob) =>
      client.postBinary(`${BASE}/items/upload`, fixtureItemsSchema, {
        body: file,
        contentType: 'application/octet-stream',
      }),
    download: (id: string, signal?: AbortSignal) =>
      client.getBlob(`${BASE}/items/${id}/file`, { signal }),
    fail: () => client.post(`${BASE}/fail`, z.never()),
    saveName: (name: string) => client.put(`${BASE}/name`, fixtureNameSchema, { name }),
    summary: (serverId: string) =>
      client.get(`/api/v1/servers/${serverId}/modules/fixture/summary`, fixtureSummarySchema),
  };
}
