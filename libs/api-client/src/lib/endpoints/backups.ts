import {
  type ServerBackupDeleteResponseDto,
  serverBackupDeleteResponseSchema,
  type ServerBackupListResponseDto,
  serverBackupListResponseSchema,
  type TaskAcceptedResponseDto,
  taskAcceptedResponseSchema,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

export function createBackupsEndpoint(client: HttpClient) {
  return {
    list: (serverId: string): Promise<ServerBackupListResponseDto> =>
      client.get(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups`,
        serverBackupListResponseSchema,
      ),

    create: (serverId: string): Promise<TaskAcceptedResponseDto> =>
      client.post(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups`,
        taskAcceptedResponseSchema,
      ),

    restore: (serverId: string, backupId: string): Promise<TaskAcceptedResponseDto> =>
      client.post(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups/${encodeURIComponent(backupId)}/restore`,
        taskAcceptedResponseSchema,
        { confirm: 'CONFIRM_RESTORE' },
      ),

    wipe: (serverId: string): Promise<TaskAcceptedResponseDto> =>
      client.post(
        `/api/v1/servers/${encodeURIComponent(serverId)}/wipe`,
        taskAcceptedResponseSchema,
        { confirm: 'CONFIRM_WIPE' },
      ),

    remove: (serverId: string, ids: string[]): Promise<ServerBackupDeleteResponseDto> =>
      client.post(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups/delete`,
        serverBackupDeleteResponseSchema,
        { ids },
      ),
  };
}
