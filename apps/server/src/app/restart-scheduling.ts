import type { FastifyInstance } from 'fastify';

import type { DatabaseInstance } from '@aegis/database';

import { sseHub } from '../services/realtime/sse-hub';
import { RestartScheduleService } from '../services/server/restart-schedule.service';
import { RestartSchedulerService } from '../services/server/restart-scheduler.service';
import type { ServerLifecycleService } from '../services/server/server-lifecycle.service';

/** Daily restart schedules: their CRUD service and the timer that runs them (DSM-00241). */
export function registerRestartScheduling(
  app: FastifyInstance,
  { db, sqlite }: DatabaseInstance,
  lifecycle: ServerLifecycleService,
): void {
  app.decorate('restartScheduleService', new RestartScheduleService({ db, sqlite, lifecycle }));

  const scheduler = new RestartSchedulerService({
    db,
    lifecycle,
    broadcast: (event, data) => sseHub.broadcast(event, data),
    logger: app.log,
    onTriggered: ({ serverId, timeOfDay }) =>
      app.auditLog.record({
        action: 'scheduledRestart',
        actorType: 'system',
        serverId,
        serverName: app.serverService.get(serverId)?.name,
        target: timeOfDay,
      }),
  });
  app.decorate('restartScheduler', scheduler);
  app.addHook('onReady', async () => {
    scheduler.start();
  });
  app.addHook('onClose', async () => {
    scheduler.close();
  });
}
