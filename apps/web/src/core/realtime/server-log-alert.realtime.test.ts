import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServerLogAlertDto, ServerLogAlertsResponseDto } from '@aegis/api-contracts';

import { notifyBackground } from '../notifications/notify';
import { serverQueries } from '../server/server.queries';

import { applyServerLogAlert } from './server-log-alert.realtime';

vi.mock('../notifications/notify', () => ({
  notifyBackground: vi.fn(),
}));

const sampleAlert: ServerLogAlertDto = {
  id: 'alert-1',
  serverId: 'srv-1',
  serverName: 'Chernarus Main',
  kind: 'rpt',
  file: 'DayZServer_x64.RPT',
  alertKind: 'diagnostic',
  severity: 'error',
  diagnosticCode: 'native_crash',
  message: 'Unhandled exception: Access Violation',
  searchHint: 'Access Violation',
  count: 1,
  at: '2026-11-17T12:00:00.000Z',
};

describe('applyServerLogAlert (Tier 3)', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
    vi.mocked(notifyBackground).mockReset();
  });

  it('prepends valid alerts into the query cache, deduplicates by id, and pushes a bell notification', () => {
    applyServerLogAlert(queryClient, sampleAlert);
    applyServerLogAlert(queryClient, sampleAlert);

    const cached = queryClient.getQueryData<ServerLogAlertsResponseDto>(
      serverQueries.logAlerts('srv-1').queryKey,
    );
    expect(cached?.alerts).toEqual([sampleAlert]);
    expect(notifyBackground).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'server.log.alert:alert-1',
        severity: 'danger',
      }),
    );
  });

  it('names a mission load failure in the bell notification title', () => {
    applyServerLogAlert(queryClient, { ...sampleAlert, diagnosticCode: 'mission_load_failed' });

    expect(notifyBackground).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('The mission failed to load') }),
    );
  });

  it('ignores malformed payloads without modifying cache or notifications', () => {
    applyServerLogAlert(queryClient, { bad: true });

    expect(queryClient.getQueryData(serverQueries.logAlerts('srv-1').queryKey)).toBeUndefined();
    expect(notifyBackground).not.toHaveBeenCalled();
  });
});
