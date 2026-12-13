import { z } from 'zod';

import {
  type CreateRestartScheduleDto,
  type RestartScheduleDto,
  type RestartScheduleListResponseDto,
  restartScheduleListResponseSchema,
  restartScheduleSchema,
  type UpdateRestartScheduleDto,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

const deleteRestartScheduleResponseSchema = z.object({ success: z.boolean() });

export function createRestartSchedulesEndpoint(client: HttpClient) {
  return {
    list: (serverId: string): Promise<RestartScheduleListResponseDto> =>
      client.get(
        `/api/v1/servers/${serverId}/restart-schedules`,
        restartScheduleListResponseSchema,
      ),

    create: (serverId: string, dto: CreateRestartScheduleDto): Promise<RestartScheduleDto> =>
      client.post(`/api/v1/servers/${serverId}/restart-schedules`, restartScheduleSchema, dto),

    update: (
      serverId: string,
      scheduleId: string,
      dto: UpdateRestartScheduleDto,
    ): Promise<RestartScheduleDto> =>
      client.patch(
        `/api/v1/servers/${serverId}/restart-schedules/${scheduleId}`,
        restartScheduleSchema,
        dto,
      ),

    delete: (serverId: string, scheduleId: string): Promise<{ success: boolean }> =>
      client.delete(
        `/api/v1/servers/${serverId}/restart-schedules/${scheduleId}`,
        deleteRestartScheduleResponseSchema,
      ),
  };
}
