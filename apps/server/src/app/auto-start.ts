import type { FastifyInstance } from 'fastify';

import type { DatabaseInstance } from '@aegis/database';

import { sseHub } from '../services/realtime/sse-hub';
import { ServerAutoStartService } from '../services/server/server-auto-start.service';
import type {
  ReadinessProbe,
  ServerLifecycleService,
} from '../services/server/server-lifecycle.service';

/** Auto-restart after a crash and start with Aegis (DSM-00417/00418). */
export function registerAutoStart(
  app: FastifyInstance,
  { db }: DatabaseInstance,
  lifecycle: ServerLifecycleService,
  portAnswers: ReadinessProbe,
): ServerAutoStartService {
  const autoStart = new ServerAutoStartService({
    db,
    lifecycle,
    portAnswers,
    clock: Date.now,
    logger: app.log,
    broadcast: (event, data) => sseHub.broadcast(event, data),
    audit: (serverId, action, reason) =>
      app.auditLog.record({
        action,
        actorType: 'system',
        serverId,
        serverName: app.serverService.get(serverId)?.name,
        ...(reason ? { details: { reason } } : {}),
      }),
  });
  app.addHook('onClose', async () => {
    autoStart.close();
  });
  return autoStart;
}
