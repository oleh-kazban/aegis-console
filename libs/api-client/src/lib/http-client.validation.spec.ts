import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HttpClient, ValidationError } from './http-client';

// TD-WEB-016: the toast shows a generic message, so the HttpClient logs the schema issues once.

const dummySchema = z.object({
  id: z.string(),
  value: z.number(),
});

describe('HttpClient schema failure logging', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs the schema issues once, with the endpoint, when a response fails its schema', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'test-1', value: 'not-a-number' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const client = new HttpClient();
    const error = await client.get('/invalid', dummySchema).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ValidationError);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('/invalid'),
      expect.arrayContaining([expect.objectContaining({ path: ['value'] })]),
    );
  });

  it('logs nothing when the response matches its schema', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'test-1', value: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await new HttpClient().get('/valid', dummySchema);

    expect(consoleError).not.toHaveBeenCalled();
  });
});
