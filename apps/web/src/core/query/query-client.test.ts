import { MutationObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { createQueryClient, queryClient, queryErrorHandler } from './query-client';

function fakeHandler() {
  return { onQueryError: vi.fn(), onRequestSucceeded: vi.fn() };
}

describe('createQueryClient', () => {
  it('keeps the default query options', () => {
    const options = createQueryClient(fakeHandler()).getDefaultOptions().queries;

    expect(options).toMatchObject({
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    });
  });

  it('reports a failing query to the handler once, with the error and the query', async () => {
    const handler = fakeHandler();
    const client = createQueryClient(handler);
    const error = new Error('boom');

    await client
      .fetchQuery({ queryKey: ['bad'], queryFn: () => Promise.reject(error), retry: false })
      .catch(() => undefined);

    expect(handler.onQueryError).toHaveBeenCalledTimes(1);
    expect(handler.onQueryError.mock.calls[0][0]).toBe(error);
    expect(handler.onQueryError.mock.calls[0][1]).toMatchObject({ queryKey: ['bad'] });
    expect(handler.onRequestSucceeded).not.toHaveBeenCalled();
  });

  it('tells the handler when a query succeeds', async () => {
    const handler = fakeHandler();
    const client = createQueryClient(handler);

    await client.fetchQuery({ queryKey: ['ok'], queryFn: () => Promise.resolve(1) });

    expect(handler.onRequestSucceeded).toHaveBeenCalledTimes(1);
    expect(handler.onQueryError).not.toHaveBeenCalled();
  });

  it('tells the handler when a mutation succeeds', async () => {
    const handler = fakeHandler();
    const client = createQueryClient(handler);

    await new MutationObserver(client, { mutationFn: () => Promise.resolve('saved') }).mutate();

    expect(handler.onRequestSucceeded).toHaveBeenCalledTimes(1);
  });

  it('does not report a failing mutation as a query error', async () => {
    const handler = fakeHandler();
    const client = createQueryClient(handler);

    await new MutationObserver(client, {
      mutationFn: () => Promise.reject(new Error('nope')),
    })
      .mutate()
      .catch(() => undefined);

    expect(handler.onQueryError).not.toHaveBeenCalled();
    expect(handler.onRequestSucceeded).not.toHaveBeenCalled();
  });

  it('exports the app client wired to the shared handler', () => {
    expect(queryErrorHandler.onQueryError).toBeTypeOf('function');
    expect(queryErrorHandler.onRequestSucceeded).toBeTypeOf('function');
    expect(queryClient.getQueryCache().config.onError).toBeTypeOf('function');
  });
});
