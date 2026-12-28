import { z } from 'zod';

import { createApiClient } from '../index';

import {
  ApiError,
  DEFAULT_REQUEST_TIMEOUT_MS,
  HttpClient,
  isConnectionProblem,
  ValidationError,
} from './http-client';

describe('HttpClient', () => {
  const dummySchema = z.object({
    id: z.string(),
    value: z.number(),
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('performs successful GET request and validates response schema', async () => {
    const mockPayload = { id: 'test-1', value: 42 };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = new HttpClient({ baseUrl: 'http://localhost:5000' });
    const result = await client.get('/test', dummySchema);

    expect(result).toEqual(mockPayload);
    const fetchCall = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(fetchCall[0]).toBe('http://localhost:5000/test');
    expect(fetchCall[1]?.method).toBe('GET');
    expect(fetchCall[1]?.headers).not.toHaveProperty('Content-Type');
  });

  it('omits Content-Type header on body-less requests and includes it when body exists', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 'test-del', value: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const client = new HttpClient();
    await client.delete('/test', dummySchema);
    const deleteCall = fetchSpy.mock.calls[0];
    expect(deleteCall[1]?.method).toBe('DELETE');
    expect(deleteCall[1]?.headers).not.toHaveProperty('Content-Type');

    await client.post('/test', dummySchema, { value: 1 });
    const postCall = fetchSpy.mock.calls[1];
    expect(postCall[1]?.method).toBe('POST');
    expect(postCall[1]?.headers).toHaveProperty('Content-Type', 'application/json');
  });

  it('throws ApiError when response is not ok', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Internal Error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = new HttpClient();
    await expect(client.get('/fail', dummySchema)).rejects.toThrow(ApiError);
  });

  it('handles non-JSON error responses gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Gateway Timeout', {
        status: 504,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );

    const client = new HttpClient();
    const errorPromise = client.get('/timeout', dummySchema);
    await expect(errorPromise).rejects.toThrow(ApiError);
    await expect(errorPromise).rejects.toMatchObject({
      status: 504,
      data: 'Gateway Timeout',
    });
  });

  it('throws ValidationError when response schema does not match', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'test-1', value: 'not-a-number' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const client = new HttpClient();
    await expect(client.get('/invalid', dummySchema)).rejects.toThrow(ValidationError);
  });

  it('serializes body for POST and PUT requests', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 'created', value: 100 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const client = new HttpClient();
    await client.post('/items', dummySchema, { value: 100 });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/items',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ value: 100 }),
      }),
    );

    await client.put('/items/1', dummySchema, { value: 200 });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/items/1',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ value: 200 }),
      }),
    );

    await client.delete('/items/1', dummySchema);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/items/1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('calls health endpoint using createApiClient', async () => {
    const healthPayload = {
      status: 'ok',
      uptime: 123.45,
      timestamp: new Date().toISOString(),
      version: '0.5.0',
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(healthPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const api = createApiClient({ baseUrl: 'http://localhost:5000' });
    const health = await api.health.get();

    expect(health.status).toBe('ok');
    expect(health.uptime).toBe(123.45);
    expect(health.version).toBe('0.5.0');
  });

  it('extracts apiMessage, errorCode, params, and fieldErrors from structured ApiError data object', () => {
    const err = new ApiError('Bad parameters', 400, {
      statusCode: 400,
      error: 'Bad Request',
      errorCode: 'VALIDATION_FAILED',
      message: 'Bad parameters',
      params: { port: 2302, occupiedBy: 'DayZ Local', locked: true },
      fieldErrors: {
        gamePort: {
          code: 'NUMBER_TOO_SMALL',
          message: 'Port must be >= 1024',
          params: { min: 1024 },
        },
      },
    });

    expect(err.apiMessage).toBe('Bad parameters');
    expect(err.errorCode).toBe('VALIDATION_FAILED');
    expect(err.params).toEqual({ port: 2302, occupiedBy: 'DayZ Local', locked: true });
    expect(err.fieldErrors).toEqual({
      gamePort: {
        code: 'NUMBER_TOO_SMALL',
        message: 'Port must be >= 1024',
        params: { min: 1024 },
      },
    });
  });

  it('gracefully returns undefined for errorCode, params, fieldErrors, and apiMessage on unstructured or invalid payloads', () => {
    const errPlainText = new ApiError('HTTP error', 502, 'Bad Gateway');
    expect(errPlainText.apiMessage).toBeUndefined();
    expect(errPlainText.errorCode).toBeUndefined();
    expect(errPlainText.params).toBeUndefined();
    expect(errPlainText.fieldErrors).toBeUndefined();

    const errInvalidFields = new ApiError('HTTP error', 400, {
      message: 12345,
      errorCode: 'not a code',
      params: { nested: { invalid: true } },
      fieldErrors: { badField: { code: '', message: '' } },
    });
    expect(errInvalidFields.apiMessage).toBeUndefined();
    expect(errInvalidFields.errorCode).toBeUndefined();
    expect(errInvalidFields.params).toBeUndefined();
    expect(errInvalidFields.fieldErrors).toBeUndefined();
  });

  it.each([
    ['FIXTURE_NAME_TAKEN', 'FIXTURE_NAME_TAKEN'],
    ['A1_B', 'A1_B'],
    ['lower_case', undefined],
    ['1_CODE', undefined],
    ['_CODE', undefined],
    ['CODE ', undefined],
    ['', undefined],
    [5, undefined],
  ])('reads the error code %j as %j, so module codes pass', (errorCode, expected) => {
    expect(new ApiError('x', 409, { errorCode }).errorCode).toBe(expected);
  });

  it('uses backend message as primary ApiError.message when HTTP request fails with structured JSON', async () => {
    const errorPayload = {
      statusCode: 409,
      error: 'Conflict',
      errorCode: 'SERVER_NAME_CONFLICT',
      message: "Server with name 'DayZ (Local)' already exists",
      params: { name: 'DayZ (Local)' },
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(errorPayload), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = new HttpClient();
    await expect(client.post('/servers', dummySchema, { name: 'DayZ (Local)' })).rejects.toSatisfy(
      (err: unknown) => {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.status).toBe(409);
        expect(apiErr.message).toBe("Server with name 'DayZ (Local)' already exists");
        expect(apiErr.apiMessage).toBe("Server with name 'DayZ (Local)' already exists");
        expect(apiErr.errorCode).toBe('SERVER_NAME_CONFLICT');
        expect(apiErr.params).toEqual({ name: 'DayZ (Local)' });
        return true;
      },
    );
  });

  it('automatically refreshes token on 401 and retries the request', async () => {
    const mockPayload = { id: 'retry-success', value: 99 };
    const refreshHandler = vi.fn().mockResolvedValue('new-token-123');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Token expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(mockPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const client = new HttpClient({
      onRefreshToken: refreshHandler,
    });
    client.setToken('old-expired-token');

    const result = await client.get('/protected-resource', dummySchema);

    expect(result).toEqual(mockPayload);
    expect(refreshHandler).toHaveBeenCalledTimes(1);
    expect(client.getToken()).toBe('new-token-123');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent 401 refresh calls into a single refresh execution', async () => {
    const mockPayload = { id: 'retry-success', value: 99 };
    let resolveRefresh: (token: string) => void;
    const refreshPromise = new Promise<string>(resolve => {
      resolveRefresh = resolve;
    });
    const refreshHandler = vi.fn().mockImplementation(() => refreshPromise);

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Token expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Token expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(mockPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(mockPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const client = new HttpClient({ onRefreshToken: refreshHandler });
    client.setToken('old-expired-token');

    const request1 = client.get('/protected-1', dummySchema);
    const request2 = client.get('/protected-2', dummySchema);

    resolveRefresh!('shared-new-token');

    const [res1, res2] = await Promise.all([request1, request2]);
    expect(res1).toEqual(mockPayload);
    expect(res2).toEqual(mockPayload);
    expect(refreshHandler).toHaveBeenCalledTimes(1);
  });

  it('resolves a 204 response without a body when the schema is z.void() (AC-3)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new HttpClient({ baseUrl: 'http://localhost:5000' });

    await expect(client.post('/no-content', z.void())).resolves.toBeUndefined();
  });

  it('rejects a 204 when the schema needs a body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new HttpClient();

    await expect(client.post('/no-content', dummySchema)).rejects.toThrow();
  });

  it('does not refresh or repeat a 401 from the sign-out endpoint (AC-3)', async () => {
    const refreshHandler = vi.fn().mockResolvedValue('new-token-123');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: 'Token expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const client = new HttpClient({ onRefreshToken: refreshHandler });
    client.setToken('expired-token');

    await expect(client.post('/api/v1/auth/logout', z.void())).rejects.toMatchObject({
      status: 401,
    });

    expect(refreshHandler).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(client.getToken()).toBe('expired-token');
  });

  it('throws 401 error if refresh handler returns null or throws', async () => {
    const refreshHandler = vi.fn().mockResolvedValue(null);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Session expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = new HttpClient({ onRefreshToken: refreshHandler });
    await expect(client.get('/protected', dummySchema)).rejects.toThrow(ApiError);
  });
});

const okSchema = z.object({ ok: z.boolean() });

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A fetch stand-in that never answers and rejects when its signal aborts, like the real one. */
function hangingFetch(_url: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal as AbortSignal;
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason));
  });
}

/** Sends the headers, then stalls the body until the signal aborts. */
function stallingBodyFetch(_url: unknown, init?: RequestInit): Promise<Response> {
  const signal = init?.signal as AbortSignal;
  const body = new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason));
    },
  });
  return Promise.resolve(new Response(body, { status: 200 }));
}

describe('HttpClient time limit, network failures and unexpected bodies', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses a 30 second default limit', () => {
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBe(30_000);
  });

  it('fails with a timeout ApiError once the default limit passes without an answer', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient();
    let settled = false;
    const pending = client.get('/slow', okSchema);
    const outcome = pending.catch((e: unknown) => e).finally(() => (settled = true));

    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      name: 'ApiError',
      kind: 'timeout',
      status: 0,
      message: 'The server did not answer in time.',
    });
    expect(isConnectionProblem(error)).toBe(true);
  });

  it('honours a per-call timeoutMs and does not pass it on to fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient();
    const pending = client.post('/slow', okSchema, { a: 1 }, { timeoutMs: 5_000 });
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'timeout' });
    assertion.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(5_000);

    await assertion;
    expect(fetchSpy.mock.calls[0][1]).not.toHaveProperty('timeoutMs');
  });

  it('lets a longer per-call limit outlast the default one', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient();
    let settled = false;
    const pending = client.get('/slow', okSchema, { timeoutMs: 60_000 });
    pending.catch(() => undefined).finally(() => (settled = true));

    await vi.advanceTimersByTimeAsync(59_999);

    expect(settled).toBe(false);
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'timeout' });
    assertion.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
  });

  it('takes the default limit from the client config', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient({ timeoutMs: 1_000 });
    const assertion = expect(client.get('/slow', okSchema)).rejects.toMatchObject({
      kind: 'timeout',
    });
    assertion.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(1_000);

    await assertion;
  });

  it('times out when the server stalls after sending the headers', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(stallingBodyFetch);
    const client = new HttpClient();
    const assertion = expect(client.get('/stall', okSchema)).rejects.toMatchObject({
      kind: 'timeout',
      status: 0,
    });
    assertion.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(30_000);

    await assertion;
  });

  it('rethrows the original error when the caller cancels, not a timeout', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient();
    const caller = new AbortController();
    const reason = new DOMException('cancelled by caller', 'AbortError');
    const pending = client.get('/slow', okSchema, { signal: caller.signal });
    const assertion = expect(pending).rejects.toBe(reason);
    assertion.catch(() => undefined);

    caller.abort(reason);

    await assertion;
  });

  it('rethrows the original error when the caller signal is already aborted', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient();
    const caller = new AbortController();
    const reason = new DOMException('already cancelled', 'AbortError');
    caller.abort(reason);

    await expect(client.get('/slow', okSchema, { signal: caller.signal })).rejects.toBe(reason);
  });

  it('clears the timer after a successful call', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ ok: true }));
    const client = new HttpClient();

    await client.get('/fast', okSchema);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the timer after a failed call', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ message: 'no' }, 500));
    const client = new HttpClient();

    await expect(client.get('/fail', okSchema)).rejects.toBeInstanceOf(ApiError);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops listening to the caller signal once the call has finished', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ ok: true }));
    const client = new HttpClient();
    const caller = new AbortController();

    await client.get('/fast', okSchema, { signal: caller.signal });
    caller.abort();

    const passed = fetchSpy.mock.calls[0][1]?.signal as AbortSignal;
    expect(passed.aborted).toBe(false);
  });

  it('forwards a caller abort to the signal that reaches fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(hangingFetch);
    const client = new HttpClient();
    const caller = new AbortController();
    const pending = client.get('/slow', okSchema, { signal: caller.signal });
    pending.catch(() => undefined);

    caller.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect((fetchSpy.mock.calls[0][1]?.signal as AbortSignal).aborted).toBe(true);
  });

  it('does not count the 401 refresh wait against the time limit and gives the retry its own timer', async () => {
    const refresh = vi.fn(
      () => new Promise<string>(resolve => setTimeout(() => resolve('fresh'), 40_000)),
    );
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ message: 'expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const client = new HttpClient({ onRefreshToken: refresh });
    const pending = client.get('/protected', okSchema);
    const assertion = expect(pending).resolves.toEqual({ ok: true });
    assertion.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(40_000);

    await assertion;
  });

  it.each([
    ['GET', false],
    ['HEAD', false],
    ['POST', true],
    ['PUT', true],
    ['PATCH', true],
    ['DELETE', true],
  ])('flags a %s timeout as possibly completed on the server: %s', async (method, expected) => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const client = new HttpClient({ timeoutMs: 50 });

    const outcome = client.request('/slow', okSchema, { method }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(50);
    const error = await outcome;

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).kind).toBe('timeout');
    expect((error as ApiError).method).toBe(method);
    expect((error as ApiError).mayHaveSucceeded).toBe(expected);
    // A read that timed out is a connection problem; a write that timed out may still be running.
    expect(isConnectionProblem(error)).toBe(!expected);
  });

  it('fails with a network ApiError when fetch rejects with a TypeError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const client = new HttpClient();

    await expect(client.get('/down', okSchema)).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'network',
      status: 0,
      message: 'The server cannot be reached.',
    });
  });

  it('rethrows an unrecognised fetch failure unchanged', async () => {
    const failure = new Error('something else');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(failure);
    const client = new HttpClient();

    await expect(client.get('/odd', okSchema)).rejects.toBe(failure);
  });

  it.each([
    ['an empty body', () => new Response('', { status: 200 })],
    [
      'an HTML page',
      () =>
        new Response('<html>proxy</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    ],
  ])(
    'fails with an unexpected-response ApiError for a 200 with %s',
    async (_name, makeResponse) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(makeResponse());
      const client = new HttpClient();

      const error = await client.get('/proxy', okSchema).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        kind: 'unexpected-response',
        status: 200,
        message: 'The server sent an unexpected response.',
      });
      expect(isConnectionProblem(error)).toBe(false);
    },
  );

  it('still resolves a 204 to undefined for a void schema', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    const client = new HttpClient();

    await expect(client.delete('/gone', z.void())).resolves.toBeUndefined();
  });

  it('still throws ValidationError for valid JSON of the wrong shape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ ok: 'yes' }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const client = new HttpClient();

    await expect(client.get('/shape', okSchema)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('HttpClient request headers', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(jsonResponse({ ok: true })),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function sentHeaders(call = 0): Record<string, string> {
    return vi.mocked(globalThis.fetch).mock.calls[call][1]?.headers as Record<string, string>;
  }

  function sentKeys(call = 0): string[] {
    return Object.keys(sentHeaders(call)).map(key => key.toLowerCase());
  }

  it('merges a Headers object', async () => {
    await new HttpClient().get('/h', okSchema, { headers: new Headers({ 'X-Trace': 'abc' }) });

    expect(sentHeaders()['x-trace']).toBe('abc');
  });

  it('merges a list of pairs', async () => {
    await new HttpClient().get('/h', okSchema, { headers: [['X-Trace', 'abc']] });

    expect(sentHeaders()['X-Trace']).toBe('abc');
  });

  it('merges a plain object', async () => {
    await new HttpClient().get('/h', okSchema, { headers: { 'X-Trace': 'abc' } });

    expect(sentHeaders()['X-Trace']).toBe('abc');
  });

  it('lets a caller entry replace an existing key whatever its case and keeps the caller case', async () => {
    const client = new HttpClient({ defaultHeaders: { 'X-Mode': 'default' } });

    await client.get('/h', okSchema, { headers: { 'x-mode': 'caller' } });

    expect(sentHeaders()['x-mode']).toBe('caller');
    expect(sentHeaders()).not.toHaveProperty('X-Mode');
  });

  it('lets the caller override the bearer token', async () => {
    const client = new HttpClient();
    client.setToken('mine');

    await client.get('/h', okSchema, { headers: { authorization: 'Basic other' } });

    expect(sentHeaders()['authorization']).toBe('Basic other');
    expect(sentHeaders()).not.toHaveProperty('Authorization');
  });

  it('keeps the bearer token when the caller sends other headers', async () => {
    const client = new HttpClient();
    client.setToken('mine');

    await client.get('/h', okSchema, { headers: new Headers({ 'X-Trace': 'abc' }) });

    expect(sentHeaders()['Authorization']).toBe('Bearer mine');
  });

  it('drops Content-Type with no body, even one the caller gave in a Headers object', async () => {
    const client = new HttpClient();

    await client.get('/h', okSchema, { headers: new Headers({ 'Content-Type': 'text/plain' }) });

    expect(sentKeys()).not.toContain('content-type');
  });

  it('keeps the default Content-Type when there is a body', async () => {
    await new HttpClient().post('/h', okSchema, { a: 1 }, { headers: [['X-Trace', 'abc']] });

    expect(sentHeaders()['Content-Type']).toBe('application/json');
    expect(sentHeaders()['X-Trace']).toBe('abc');
  });
});

describe('isConnectionProblem', () => {
  it.each([
    ['a timeout', new ApiError('t', 0, undefined, 'timeout'), true],
    ['a network failure', new ApiError('n', 0, undefined, 'network'), true],
    ['a 502 without an error code', new ApiError('x', 502, 'Bad Gateway'), true],
    ['a 503 without an error code', new ApiError('x', 503, { message: 'down' }), true],
    ['a 504 without an error code', new ApiError('x', 504, undefined), true],
    [
      'a 503 with an Aegis error code',
      new ApiError('x', 503, { errorCode: 'VALIDATION_FAILED' }),
      false,
    ],
    ['a 500', new ApiError('x', 500, undefined), false],
    ['a 404', new ApiError('x', 404, undefined), false],
    ['an unexpected response', new ApiError('u', 200, undefined, 'unexpected-response'), false],
    ['a plain Error', new Error('boom'), false],
    ['a non-error value', 'boom', false],
  ])('treats %s as connection problem = %s', (_name, error, expected) => {
    expect(isConnectionProblem(error)).toBe(expected);
    if (error instanceof ApiError) expect(error.isConnectionProblem).toBe(expected);
  });

  it('defaults an ApiError to the http kind', () => {
    expect(new ApiError('x', 500).kind).toBe('http');
  });
});
