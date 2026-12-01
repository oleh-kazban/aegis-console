import { CancelledError } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, isConnectionProblem } from '@aegis/api-client';

import { markConnectionToastShown, resetConnectionOutage } from '../notifications';

import { createQueryErrorHandler } from './query-error-handler';

const network = () => new ApiError('x', 0, undefined, 'network');
const timeout = () => new ApiError('x', 0, undefined, 'timeout');
const serverError = (message: string) => new ApiError(message, 500, { message });

const plainQuery = { meta: undefined } as never;
const optedOutQuery = { meta: { suppressErrorToast: true } } as never;

describe('createQueryErrorHandler', () => {
  let nowMs: number;
  const now = () => nowMs;
  // Like notifyApiError: a toast for a connection problem sets the shared outage gate.
  const notify = vi.fn((error: unknown) => {
    if (isConnectionProblem(error)) markConnectionToastShown();
    return 'toast-id';
  });

  beforeEach(() => {
    nowMs = 1_000_000;
    notify.mockClear();
    resetConnectionOutage();
  });

  const build = () => createQueryErrorHandler({ notify, now });

  describe('connection problems', () => {
    it('toasts a lost connection once however many queries fail', () => {
      const handler = build();

      handler.onQueryError(network(), plainQuery);
      handler.onQueryError(network(), plainQuery);
      handler.onQueryError(timeout(), plainQuery);

      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(expect.any(ApiError), 'Could Not Load Data');
    });

    it('toasts a 503 proxy answer without an error code like a lost connection', () => {
      const handler = build();

      handler.onQueryError(new ApiError('x', 503, '<html>'), plainQuery);
      handler.onQueryError(network(), plainQuery);

      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('stays silent while an earlier toast (for example from a save) already marked the outage', () => {
      markConnectionToastShown();
      const handler = build();

      handler.onQueryError(network(), plainQuery);

      expect(notify).not.toHaveBeenCalled();
    });

    it('stays silent for the whole outage, however long it lasts', () => {
      const handler = build();
      handler.onQueryError(network(), plainQuery);

      nowMs += 10 * 60_000;
      handler.onQueryError(network(), plainQuery);

      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('does not toast again within a minute when one failing endpoint keeps resetting the gate', () => {
      const handler = build();
      handler.onQueryError(network(), plainQuery);
      handler.onRequestSucceeded(); // another query worked in between
      nowMs += 10_000;

      handler.onQueryError(network(), plainQuery);

      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('toasts again after the minute once a request has worked in between', () => {
      const handler = build();
      handler.onQueryError(network(), plainQuery);
      handler.onRequestSucceeded();
      nowMs += 60_001;

      handler.onQueryError(network(), plainQuery);

      expect(notify).toHaveBeenCalledTimes(2);
    });

    it('toasts a connection problem even when the query opts out', () => {
      const handler = build();

      handler.onQueryError(network(), optedOutQuery);

      expect(notify).toHaveBeenCalledTimes(1);
    });
  });

  describe('other failed loads', () => {
    it.each([
      {
        name: 'two different messages within a minute',
        gap: 1_000,
        second: 'Config is locked',
        calls: 2,
      },
      { name: 'the same message within a minute', gap: 59_999, second: 'Disk is full', calls: 1 },
      {
        name: 'the same message once the minute has passed',
        gap: 60_001,
        second: 'Disk is full',
        calls: 2,
      },
    ])('toasts $name $calls time(s)', ({ gap, second, calls }) => {
      const handler = build();

      handler.onQueryError(serverError('Disk is full'), plainQuery);
      nowMs += gap;
      handler.onQueryError(serverError(second), plainQuery);

      expect(notify).toHaveBeenCalledTimes(calls);
    });

    it('counts the window from the last toast, not from the last failure', () => {
      const handler = build();

      handler.onQueryError(serverError('Disk is full'), plainQuery);
      nowMs += 40_000;
      handler.onQueryError(serverError('Disk is full'), plainQuery);
      nowMs += 40_000;
      handler.onQueryError(serverError('Disk is full'), plainQuery);

      expect(notify).toHaveBeenCalledTimes(2);
    });

    it('honours a custom window', () => {
      const handler = createQueryErrorHandler({ notify, now, windowMs: 5_000 });

      handler.onQueryError(serverError('Disk is full'), plainQuery);
      nowMs += 5_001;
      handler.onQueryError(serverError('Disk is full'), plainQuery);

      expect(notify).toHaveBeenCalledTimes(2);
    });

    it('does not reset the window when a request succeeds', () => {
      const handler = build();
      handler.onQueryError(serverError('Disk is full'), plainQuery);

      handler.onRequestSucceeded();
      handler.onQueryError(serverError('Disk is full'), plainQuery);

      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('toasts a plain Error that is not an ApiError', () => {
      const handler = build();

      handler.onQueryError(new Error('Something broke'), plainQuery);

      expect(notify).toHaveBeenCalledWith(expect.any(Error), 'Could Not Load Data');
    });
  });

  describe('errors that never toast', () => {
    it('ignores a 401 answer', () => {
      const handler = build();

      handler.onQueryError(
        new ApiError('Token expired', 401, { message: 'Token expired' }),
        plainQuery,
      );

      expect(notify).not.toHaveBeenCalled();
    });

    it('ignores a query cancelled by the app (CancelledError)', () => {
      const handler = build();

      handler.onQueryError(new CancelledError(), plainQuery);

      expect(notify).not.toHaveBeenCalled();
    });

    it('ignores an AbortError', () => {
      const handler = build();

      handler.onQueryError(new DOMException('aborted', 'AbortError'), plainQuery);

      expect(notify).not.toHaveBeenCalled();
    });

    it('does not toast an error from a query that opts out', () => {
      const handler = build();

      handler.onQueryError(serverError('Server not found'), optedOutQuery);

      expect(notify).not.toHaveBeenCalled();
    });

    it('does not let an opted-out error use up the window of the same message', () => {
      const handler = build();
      handler.onQueryError(serverError('Server not found'), optedOutQuery);

      handler.onQueryError(serverError('Server not found'), plainQuery);

      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('still toasts when the flag is false', () => {
      const handler = build();

      handler.onQueryError(serverError('Disk is full'), {
        meta: { suppressErrorToast: false },
      } as never);

      expect(notify).toHaveBeenCalledTimes(1);
    });
  });
});
