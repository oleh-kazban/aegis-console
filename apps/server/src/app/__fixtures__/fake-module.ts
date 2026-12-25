import type { FastifyPluginAsync } from 'fastify';
import { vi } from 'vitest';

export const FAKE_MODULE_ID = 'fake-module';

/** A test-only module with a read and a write route, plus hooks of its own, all spied on. */
export function createFakeModule() {
  const handler = vi.fn();
  const hook = vi.fn();
  const routes: FastifyPluginAsync = async scope => {
    scope.addHook('onRequest', async () => hook());
    scope.route({
      method: ['GET', 'POST'],
      url: '/ping',
      onRequest: async () => hook(),
      handler: async () => {
        handler();
        return { pong: true };
      },
    });
  };
  const manifest = {
    id: FAKE_MODULE_ID,
    name: { 'en-US': 'Fake', 'uk-UA': 'Fake' },
    requires: { addons: ['fake.pbo'] },
    mapLayerIds: [],
  };
  return { entry: { manifest, part: { routes } }, handler, hook };
}
