import type { FastifyInstance } from 'fastify';

import { isServerActiveStatus } from '@aegis/api-contracts';

import { ServerLogMonitor } from '../services/logs/server-log-monitor';
import { sseHub } from '../services/realtime/sse-hub';
import { resolveProfileDirectory } from '../services/server/battleye-config.service';

/** Creates the log monitor, decorates the app with it, and ties it to the app lifecycle. */
export function registerLogMonitor(app: FastifyInstance): void {
  const logMonitor = new ServerLogMonitor({
    listActiveServers: () =>
      app.serverService
        .list()
        .filter(server => isServerActiveStatus(server.status))
        .map(server => {
          let profilesDir: string | null;
          try {
            profilesDir = resolveProfileDirectory(server);
          } catch {
            profilesDir = null;
          }
          return { id: server.id, name: server.name, profilesDir };
        }),
    broadcast: (event, data) => sseHub.broadcast(event, data),
    onError: error => app.log.warn({ err: error }, 'Log monitor poll failed'),
  });
  app.decorate('logMonitor', logMonitor);
  app.addHook('onReady', async () => {
    logMonitor.start();
  });
  app.addHook('onClose', async () => {
    logMonitor.close();
  });
}
