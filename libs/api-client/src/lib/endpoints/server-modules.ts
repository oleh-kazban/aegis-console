import {
  type ServerModuleDto,
  serverModuleSchema,
  type ServerModulesResponseDto,
  serverModulesResponseSchema,
  type UpdateServerModuleDto,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

export function createServerModulesEndpoint(client: HttpClient) {
  return {
    list: (serverId: string): Promise<ServerModulesResponseDto> =>
      client.get(`/api/v1/servers/${serverId}/modules`, serverModulesResponseSchema),

    setState: (
      serverId: string,
      moduleId: string,
      dto: UpdateServerModuleDto,
    ): Promise<ServerModuleDto> =>
      client.put(`/api/v1/servers/${serverId}/modules/${moduleId}`, serverModuleSchema, dto),
  };
}
