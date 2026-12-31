import {
  type ServerBackupDeleteResponseDto,
  serverBackupDeleteResponseSchema,
  type ServerBackupDownloadTicketDto,
  serverBackupDownloadTicketSchema,
  type ServerBackupListResponseDto,
  serverBackupListResponseSchema,
  type ServerBackupRetentionDto,
  serverBackupRetentionSchema,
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

    createDownloadTicket: (
      serverId: string,
      backupId: string,
    ): Promise<ServerBackupDownloadTicketDto> =>
      client.post(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups/${encodeURIComponent(backupId)}/download-ticket`,
        serverBackupDownloadTicketSchema,
      ),

    /** For a native browser download; the single-use ticket stands in for the Bearer header. */
    downloadUrl: (serverId: string, backupId: string, ticket: string): string =>
      client.buildUrl(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups/${encodeURIComponent(backupId)}/download?ticket=${encodeURIComponent(ticket)}`,
      ),

    setRetention: (serverId: string, keepLast: number | null): Promise<ServerBackupRetentionDto> =>
      client.put(
        `/api/v1/servers/${encodeURIComponent(serverId)}/backups/retention`,
        serverBackupRetentionSchema,
        { keepLast },
      ),
  };
}
