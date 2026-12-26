import { type ZodType } from 'zod';

import {
  type ApiErrorCode,
  type ApiErrorParams,
  apiErrorParamsSchema,
  type ApiFieldErrorsMap,
  apiFieldErrorsMapSchema,
} from '@aegis/api-contracts';

export type RefreshTokenHandler = () => Promise<string | null>;

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export type RequestOptions = RequestInit & { timeoutMs?: number };

export interface HttpClientConfig {
  baseUrl?: string;
  defaultHeaders?: Record<string, string>;
  onRefreshToken?: RefreshTokenHandler;
  timeoutMs?: number;
}

export type ApiErrorKind = 'http' | 'timeout' | 'network' | 'unexpected-response';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly data?: unknown,
    public readonly kind: ApiErrorKind = 'http',
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** HTTP method of the failed request (set for timeouts and network failures). */
  method?: string;

  /** True for a timeout of a state-changing request: the server may still finish the work. */
  get mayHaveSucceeded(): boolean {
    return (
      this.kind === 'timeout' &&
      this.method !== undefined &&
      !['GET', 'HEAD'].includes(this.method.toUpperCase())
    );
  }

  /** True when the server could not be reached or a proxy answered for a stopped server. */
  get isConnectionProblem(): boolean {
    return (
      (this.kind === 'timeout' && !this.mayHaveSucceeded) ||
      this.kind === 'network' ||
      (this.kind === 'http' &&
        [502, 503, 504].includes(this.status) &&
        this.errorCode === undefined)
    );
  }

  get apiMessage(): string | undefined {
    if (this.data && typeof this.data === 'object' && 'message' in this.data) {
      const msg = (this.data as { message: unknown }).message;
      return typeof msg === 'string' ? msg : undefined;
    }
    return undefined;
  }

  /** A core code, or a module's own code: any string of the code shape. */
  get errorCode(): ApiErrorCode | (string & {}) | undefined {
    if (this.data && typeof this.data === 'object' && 'errorCode' in this.data) {
      const code = (this.data as { errorCode: unknown }).errorCode;
      return typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code) ? code : undefined;
    }
    return undefined;
  }

  get params(): ApiErrorParams | undefined {
    if (this.data && typeof this.data === 'object' && 'params' in this.data) {
      const parsed = apiErrorParamsSchema.safeParse((this.data as { params: unknown }).params);
      return parsed.success ? parsed.data : undefined;
    }
    return undefined;
  }

  get fieldErrors(): ApiFieldErrorsMap | undefined {
    if (this.data && typeof this.data === 'object' && 'fieldErrors' in this.data) {
      const parsed = apiFieldErrorsMapSchema.safeParse(
        (this.data as { fieldErrors: unknown }).fieldErrors,
      );
      return parsed.success ? parsed.data : undefined;
    }
    return undefined;
  }
}

export function isConnectionProblem(error: unknown): boolean {
  return error instanceof ApiError && error.isConnectionProblem;
}

function toHeaderEntries(headers: HeadersInit | undefined): [string, string][] {
  if (!headers) return [];
  if (headers instanceof Headers) return [...headers.entries()];
  if (Array.isArray(headers)) return headers.map(([key, value]) => [key, value]);
  return Object.entries(headers);
}

export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: unknown,
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class HttpClient {
  private readonly baseUrl: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly timeoutMs: number;
  private token: string | null = null;
  private onRefreshToken: RefreshTokenHandler | null = null;
  private refreshPromise: Promise<string | null> | null = null;

  constructor(config: HttpClientConfig = {}) {
    this.baseUrl = config.baseUrl ?? '';
    this.defaultHeaders = {
      'Content-Type': 'application/json',
      ...config.defaultHeaders,
    };
    this.onRefreshToken = config.onRefreshToken ?? null;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  setOnRefreshToken(handler: RefreshTokenHandler | null): void {
    this.onRefreshToken = handler;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  buildUrl(endpoint: string): string {
    return `${this.baseUrl}${endpoint}`;
  }

  private prepareHeaders(init: RequestInit): Record<string, string> {
    const headers: Record<string, string> = {
      ...this.defaultHeaders,
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    };

    for (const [key, value] of toHeaderEntries(init.headers)) {
      for (const existing of Object.keys(headers)) {
        if (existing.toLowerCase() === key.toLowerCase()) {
          delete headers[existing];
        }
      }
      headers[key] = value;
    }

    if (init.body === undefined || init.body === null) {
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'content-type') {
          delete headers[key];
        }
      }
    }

    return headers;
  }

  /** Runs fetch and the body read under one time limit. */
  private async exchange<T>(
    url: string,
    init: RequestInit,
    timeoutMs: number,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const callerSignal = init.signal;
    const onCallerAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) {
      onCallerAbort();
    } else {
      callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    }

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      return await read(response);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (timedOut) {
        throw Object.assign(
          new ApiError('The server did not answer in time.', 0, undefined, 'timeout'),
          { method: init.method ?? 'GET' },
        );
      }
      if (callerSignal?.aborted) throw error;
      if (error instanceof TypeError) {
        throw Object.assign(
          new ApiError('The server cannot be reached.', 0, undefined, 'network'),
          { method: init.method ?? 'GET' },
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }

  private async tryRefreshToken(): Promise<string | null> {
    if (!this.refreshPromise && this.onRefreshToken) {
      this.refreshPromise = this.onRefreshToken().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  private canRefresh(response: Response, endpoint: string, isRetry: boolean): boolean {
    return (
      response.status === 401 &&
      !isRetry &&
      Boolean(this.onRefreshToken) &&
      !endpoint.includes('/auth/login') &&
      !endpoint.includes('/auth/refresh') &&
      !endpoint.includes('/auth/logout')
    );
  }

  private toApiError(status: number, rawText: string): ApiError {
    let errorData: unknown;
    try {
      errorData = JSON.parse(rawText);
    } catch {
      errorData = rawText;
    }
    const apiMessage =
      errorData &&
      typeof errorData === 'object' &&
      'message' in errorData &&
      typeof (errorData as { message: unknown }).message === 'string'
        ? (errorData as { message: string }).message
        : undefined;
    return new ApiError(
      apiMessage ?? `HTTP request failed with status ${status}`,
      status,
      errorData,
    );
  }

  async request<T>(
    endpoint: string,
    schema: ZodType<T>,
    init: RequestOptions = {},
    isRetry = false,
  ): Promise<T> {
    const { timeoutMs = this.timeoutMs, ...fetchInit } = init;
    const url = `${this.baseUrl}${endpoint}`;
    const headers = this.prepareHeaders(fetchInit);

    const { response, body } = await this.exchange(
      url,
      { ...fetchInit, headers },
      timeoutMs,
      async (res): Promise<{ response: Response; body?: unknown }> => {
        if (res.ok) {
          if (res.status === 204) return { response: res };
          try {
            return { response: res, body: await res.json() };
          } catch (error) {
            if (error instanceof SyntaxError) {
              throw new ApiError(
                'The server sent an unexpected response.',
                res.status,
                undefined,
                'unexpected-response',
              );
            }
            throw error;
          }
        }
        if (this.canRefresh(res, endpoint, isRetry)) return { response: res };
        return { response: res, body: await res.text() };
      },
    );

    if (!response.ok) {
      if (this.canRefresh(response, endpoint, isRetry)) {
        const newAccessToken = await this.tryRefreshToken();
        if (newAccessToken) {
          this.setToken(newAccessToken);
          return this.request(endpoint, schema, init, true);
        }
        const rawText = await response.text();
        throw this.toApiError(response.status, rawText);
      }
      throw this.toApiError(response.status, typeof body === 'string' ? body : '');
    }

    const result = schema.safeParse(body);

    if (!result.success) {
      // The toast shows a generic message; support reads the issues here.
      console.error(`Response schema validation failed for ${endpoint}:`, result.error.issues);
      throw new ValidationError('Response schema validation failed', result.error.issues);
    }

    return result.data;
  }

  get<T>(endpoint: string, schema: ZodType<T>, init?: Omit<RequestOptions, 'method'>): Promise<T> {
    return this.request(endpoint, schema, { ...init, method: 'GET' });
  }

  /** Fetches a binary/file response with auth, refresh-token retry, and structured API errors. */
  async getBlob(
    endpoint: string,
    init: Omit<RequestOptions, 'method'> = {},
    isRetry = false,
  ): Promise<{ blob: Blob; contentDisposition: string | null }> {
    const url = this.buildUrl(endpoint);
    const { timeoutMs = this.timeoutMs, ...fetchInit } = init;
    const headers = this.prepareHeaders({ ...fetchInit, method: 'GET' });

    const { response, blob, errorBody } = await this.exchange(
      url,
      { ...fetchInit, method: 'GET', headers },
      timeoutMs,
      async res => {
        if (res.ok) {
          return { response: res, blob: await res.blob(), errorBody: undefined };
        }
        if (this.canRefresh(res, endpoint, isRetry)) {
          return { response: res, blob: undefined, errorBody: undefined };
        }
        return { response: res, blob: undefined, errorBody: await res.text() };
      },
    );

    if (!response.ok) {
      if (this.canRefresh(response, endpoint, isRetry)) {
        const newAccessToken = await this.tryRefreshToken();
        if (newAccessToken) {
          this.setToken(newAccessToken);
          return this.getBlob(endpoint, init, true);
        }
        throw this.toApiError(response.status, await response.text());
      }
      throw this.toApiError(response.status, errorBody ?? '');
    }

    return {
      blob: blob as Blob,
      contentDisposition: response.headers.get('content-disposition'),
    };
  }

  post<T>(
    endpoint: string,
    schema: ZodType<T>,
    body?: unknown,
    init?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<T> {
    return this.request(endpoint, schema, {
      ...init,
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  postBinary<T>(
    endpoint: string,
    schema: ZodType<T>,
    options: Omit<RequestOptions, 'method' | 'body'> & { body: BodyInit; contentType: string },
  ): Promise<T> {
    const { body, contentType, ...init } = options;
    return this.request(endpoint, schema, {
      ...init,
      method: 'POST',
      body,
      headers: {
        'Content-Type': contentType,
        ...Object.fromEntries(toHeaderEntries(init.headers)),
      },
    });
  }

  put<T>(
    endpoint: string,
    schema: ZodType<T>,
    body?: unknown,
    init?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<T> {
    return this.request(endpoint, schema, {
      ...init,
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  patch<T>(
    endpoint: string,
    schema: ZodType<T>,
    body?: unknown,
    init?: Omit<RequestOptions, 'method' | 'body'>,
  ): Promise<T> {
    return this.request(endpoint, schema, {
      ...init,
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(
    endpoint: string,
    schema: ZodType<T>,
    init?: Omit<RequestOptions, 'method'>,
  ): Promise<T> {
    return this.request(endpoint, schema, { ...init, method: 'DELETE' });
  }
}
