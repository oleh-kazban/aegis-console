import { z } from 'zod';

import {
  type BackgroundTasksListResponseDto,
  backgroundTasksListResponseSchema,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

const cancelTaskResponseSchema = z.object({
  success: z.boolean(),
});

export function createTasksEndpoint(client: HttpClient) {
  return {
    list: (): Promise<BackgroundTasksListResponseDto> =>
      client.get('/api/v1/tasks', backgroundTasksListResponseSchema),

    cancel: (taskId: string): Promise<{ success: boolean }> =>
      client.post(`/api/v1/tasks/${encodeURIComponent(taskId)}/cancel`, cancelTaskResponseSchema),
  };
}
