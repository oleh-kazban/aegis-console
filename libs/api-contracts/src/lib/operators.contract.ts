import { z } from 'zod';

import { usernameSchema } from './credentials.contract';

export const operatorSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().nullable(),
  role: z.enum(['root', 'admin']),
  disabled: z.boolean(),
  mustChangePassword: z.boolean(),
  createdAt: z.iso.datetime(),
  lastLoginAt: z.iso.datetime().nullable(),
});
export type OperatorDto = z.infer<typeof operatorSchema>;

export const operatorListResponseSchema = z.object({ operators: z.array(operatorSchema) });
export type OperatorListResponseDto = z.infer<typeof operatorListResponseSchema>;

export const createOperatorRequestSchema = z.object({ username: usernameSchema });
export type CreateOperatorRequestDto = z.infer<typeof createOperatorRequestSchema>;

/** The only response that ever carries a temporary password. */
export const operatorPasswordResponseSchema = z.object({
  operator: operatorSchema,
  temporaryPassword: z.string().min(1),
});
export type OperatorPasswordResponseDto = z.infer<typeof operatorPasswordResponseSchema>;

export const updateOperatorRequestSchema = z.object({ disabled: z.boolean() });
export type UpdateOperatorRequestDto = z.infer<typeof updateOperatorRequestSchema>;

export const operatorResponseSchema = z.object({ operator: operatorSchema });
export type OperatorResponseDto = z.infer<typeof operatorResponseSchema>;

export const operatorIdParamSchema = z.object({ id: z.uuid() });
export const operatorSessionParamSchema = z.object({ id: z.uuid(), sessionId: z.uuid() });
