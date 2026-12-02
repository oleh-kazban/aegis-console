import type { FastifyReply } from 'fastify';
import type { ZodError, ZodType } from 'zod';

import { formatZodFieldErrors, sendApiError } from './api-error';

/** Parses `input`; on failure sends a 400 VALIDATION_FAILED and returns null. */
export function parseOrSend<T>(
  reply: FastifyReply,
  schema: ZodType<T>,
  input: unknown,
  options?: { message?: string | ((error: ZodError) => string) },
): T | null {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const override = options?.message;
  const message =
    typeof override === 'function'
      ? override(result.error)
      : (override ?? result.error.issues[0].message);
  sendApiError(reply, 400, 'VALIDATION_FAILED', {
    message,
    fieldErrors: formatZodFieldErrors(result.error),
  });
  return null;
}
