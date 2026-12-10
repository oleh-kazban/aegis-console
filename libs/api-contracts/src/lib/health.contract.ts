import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  uptime: z.number().nonnegative(),
  timestamp: z.iso.datetime(),
});

export type HealthResponseDto = z.infer<typeof healthResponseSchema>;
