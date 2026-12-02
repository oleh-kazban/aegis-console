import type { FastifyReply } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { formatZodFieldErrors, sendApiError } from './api-error';
import { parseOrSend } from './request-parse';

vi.mock('./api-error', async importOriginal => {
  const actual = await importOriginal<typeof import('./api-error')>();
  return { ...actual, sendApiError: vi.fn() };
});

const schema = z.object({
  name: z.string().min(3, 'Name is too short'),
  port: z.number({ message: 'Port must be a number' }),
});

const reply = {} as FastifyReply;

function issuesOf(input: unknown) {
  const result = schema.safeParse(input);
  if (result.success) throw new Error('expected the input to be invalid');
  return result.error;
}

describe('parseOrSend (R-HELP-3)', () => {
  beforeEach(() => {
    vi.mocked(sendApiError).mockClear();
  });

  it('returns the parsed data and sends nothing on success', () => {
    const data = parseOrSend(reply, schema, { name: 'abc', port: 1 });

    expect(data).toEqual({ name: 'abc', port: 1 });
    expect(sendApiError).not.toHaveBeenCalled();
  });

  it('returns null and sends a 400 VALIDATION_FAILED with field errors on failure', () => {
    const input = { name: 'a', port: 1 };

    const data = parseOrSend(reply, schema, input);

    expect(data).toBeNull();
    expect(sendApiError).toHaveBeenCalledTimes(1);
    expect(sendApiError).toHaveBeenCalledWith(reply, 400, 'VALIDATION_FAILED', {
      message: 'Name is too short',
      fieldErrors: formatZodFieldErrors(issuesOf(input)),
    });
  });

  it('uses the first issue message by default', () => {
    const input = { name: 'a', port: 'x' };

    parseOrSend(reply, schema, input);

    expect(sendApiError).toHaveBeenCalledWith(
      reply,
      400,
      'VALIDATION_FAILED',
      expect.objectContaining({ message: issuesOf(input).issues[0]?.message }),
    );
  });

  it('uses a string message override', () => {
    parseOrSend(reply, schema, {}, { message: 'Invalid request payload' });

    expect(sendApiError).toHaveBeenCalledWith(
      reply,
      400,
      'VALIDATION_FAILED',
      expect.objectContaining({ message: 'Invalid request payload' }),
    );
  });

  it('calls a function message override with the zod error', () => {
    const input = { name: 'a', port: 1 };
    const message = vi.fn(() => 'custom from error');

    parseOrSend(reply, schema, input, { message });

    expect(message).toHaveBeenCalledTimes(1);
    expect(message.mock.calls[0]?.[0]).toBeInstanceOf(z.ZodError);
    expect(sendApiError).toHaveBeenCalledWith(
      reply,
      400,
      'VALIDATION_FAILED',
      expect.objectContaining({ message: 'custom from error' }),
    );
  });

  it('does not call the message override on success', () => {
    const message = vi.fn(() => 'unused');

    parseOrSend(reply, schema, { name: 'abc', port: 1 }, { message });

    expect(message).not.toHaveBeenCalled();
  });
});
