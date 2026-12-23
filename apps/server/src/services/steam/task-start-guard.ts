import { eq } from 'drizzle-orm';

import { isServerActiveStatus } from '@aegis/api-contracts';
import { type DsmDatabase, type Server, servers } from '@aegis/database';

import { ServiceError } from '../service-error';

import type { SteamRunnerService } from './steam-runner.service';

/**
 * Synchronous last check before a SteamCMD task registers. It re-reads the server row, because the
 * row captured by the route is stale after the awaited health check, and refuses while the shared
 * SteamCMD runner is busy with a status query, sign-in or install.
 */
export function assertServerIdleForSteamCmdTask(params: {
  db: DsmDatabase;
  runner: SteamRunnerService;
  server: Server;
  message: string;
}): void {
  const { db, runner, server, message } = params;
  const current = db.select().from(servers).where(eq(servers.id, server.id)).get() ?? server;
  if (isServerActiveStatus(current.status)) {
    throw new ServiceError(409, 'SERVER_RUNNING_CONFIG_LOCKED', message, {
      params: { id: current.id, name: current.name, status: current.status },
    });
  }
  if (runner.isBusy()) {
    throw new ServiceError(
      409,
      'TASK_CONCURRENCY_CONFLICT',
      'SteamCMD is busy with another operation. Try again in a moment.',
    );
  }
}
