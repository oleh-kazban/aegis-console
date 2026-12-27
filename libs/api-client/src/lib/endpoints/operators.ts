import { z } from 'zod';

import {
  type CreateOperatorRequestDto,
  type OperatorListResponseDto,
  operatorListResponseSchema,
  type OperatorPasswordResponseDto,
  operatorPasswordResponseSchema,
  type OperatorResponseDto,
  operatorResponseSchema,
  type SessionListResponseDto,
  sessionListResponseSchema,
  type UpdateOperatorRequestDto,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

const operatorUrl = (id: string) => `/api/v1/operators/${encodeURIComponent(id)}`;

export function createOperatorsEndpoint(client: HttpClient) {
  return {
    list: (): Promise<OperatorListResponseDto> =>
      client.get('/api/v1/operators', operatorListResponseSchema),

    create: (dto: CreateOperatorRequestDto): Promise<OperatorPasswordResponseDto> =>
      client.post('/api/v1/operators', operatorPasswordResponseSchema, dto),

    setDisabled: (id: string, dto: UpdateOperatorRequestDto): Promise<OperatorResponseDto> =>
      client.patch(operatorUrl(id), operatorResponseSchema, dto),

    resetPassword: (id: string): Promise<OperatorPasswordResponseDto> =>
      client.post(`${operatorUrl(id)}/reset-password`, operatorPasswordResponseSchema),

    listSessions: (id: string): Promise<SessionListResponseDto> =>
      client.get(`${operatorUrl(id)}/sessions`, sessionListResponseSchema),

    revokeSession: (id: string, sessionId: string): Promise<void> =>
      client.delete(`${operatorUrl(id)}/sessions/${encodeURIComponent(sessionId)}`, z.void()),

    revokeSessions: (id: string): Promise<void> =>
      client.post(`${operatorUrl(id)}/revoke-sessions`, z.void()),

    remove: (id: string): Promise<void> => client.delete(operatorUrl(id), z.void()),
  };
}
