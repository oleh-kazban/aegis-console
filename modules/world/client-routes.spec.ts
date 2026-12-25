import { expect, it } from 'vitest';

import { createModuleTestApp } from '@aegis/module-api/server/testing';

import { createWorldApi } from './web/api';
import { manifest } from './manifest';
import * as part from './server';

it('registers a route for every call of the module client', async () => {
  const kit = await createModuleTestApp({ manifest, part });

  const unanswered = kit.unregisteredClientCalls(createWorldApi);
  await kit.close();

  expect(unanswered).toEqual([]);
});
