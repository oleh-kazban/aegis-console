import { createAuditEndpoint } from './lib/endpoints/audit';
import { createAuthEndpoint } from './lib/endpoints/auth';
import { createBackupsEndpoint } from './lib/endpoints/backups';
import { createHealthEndpoint } from './lib/endpoints/health';
import { createModsEndpoint } from './lib/endpoints/mods';
import { createOperatorsEndpoint } from './lib/endpoints/operators';
import { createProfileEndpoint } from './lib/endpoints/profile';
import { createRealtimeEndpoint } from './lib/endpoints/realtime';
import { createRestartSchedulesEndpoint } from './lib/endpoints/restart-schedules';
import { createServerConfigEndpoint } from './lib/endpoints/server-config';
import { createServerModulesEndpoint } from './lib/endpoints/server-modules';
import { createServersEndpoint } from './lib/endpoints/servers';
import { createSessionsEndpoint } from './lib/endpoints/sessions';
import { createSetupEndpoint } from './lib/endpoints/setup';
import { createSteamEndpoint } from './lib/endpoints/steam';
import { createTasksEndpoint } from './lib/endpoints/tasks';
import { HttpClient, type HttpClientConfig } from './lib/http-client';

export * from './lib/endpoints/audit';
export * from './lib/endpoints/auth';
export * from './lib/endpoints/backups';
export * from './lib/endpoints/health';
export * from './lib/endpoints/mods';
export * from './lib/endpoints/operators';
export * from './lib/endpoints/profile';
export * from './lib/endpoints/realtime';
export * from './lib/endpoints/restart-schedules';
export * from './lib/endpoints/server-config';
export * from './lib/endpoints/server-modules';
export * from './lib/endpoints/servers';
export * from './lib/endpoints/sessions';
export * from './lib/endpoints/setup';
export * from './lib/endpoints/steam';
export * from './lib/endpoints/tasks';
export * from './lib/http-client';

export function createApiClient(config: HttpClientConfig = {}) {
  const client = new HttpClient(config);

  return {
    client,
    audit: createAuditEndpoint(client),
    auth: createAuthEndpoint(client),
    backups: createBackupsEndpoint(client),
    health: createHealthEndpoint(client),
    mods: createModsEndpoint(client),
    operators: createOperatorsEndpoint(client),
    profile: createProfileEndpoint(client),
    realtime: createRealtimeEndpoint(client),
    restartSchedules: createRestartSchedulesEndpoint(client),
    serverConfig: createServerConfigEndpoint(client),
    serverModules: createServerModulesEndpoint(client),
    servers: createServersEndpoint(client),
    sessions: createSessionsEndpoint(client),
    setup: createSetupEndpoint(client),
    steam: createSteamEndpoint(client),
    tasks: createTasksEndpoint(client),
  };
}

export const apiClient = createApiClient();
