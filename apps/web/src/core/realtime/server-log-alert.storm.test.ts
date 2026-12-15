import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServerLogAlertDto, ServerLogAlertsResponseDto } from '@aegis/api-contracts';

import { notifyBackground } from '../notifications/notify';
import { serverQueries } from '../server/server.queries';

import { applyServerLogAlert } from './server-log-alert.realtime';

vi.mock('../notifications/notify', () => ({
  notifyBackground: vi.fn(),
}));

const storm: ServerLogAlertDto = {
  id: 'storm-1',
  serverId: 'srv-1',
  serverName: 'Chernarus Main',
  kind: 'script',
  file: 'script_1.log',
  alertKind: 'error_storm',
  severity: 'warning',
  diagnosticCode: null,
  message: 'SCRIPT (E): boom',
  searchHint: 'SCRIPT (E): boom',
  count: 77,
  at: '2026-11-17T12:00:00.000Z',
};

describe('applyServerLogAlert error storms and the cache bound (AC-5)', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
    vi.mocked(notifyBackground).mockReset();
  });

  it('raises an error storm as a warning notification that names the server and the count', () => {
    applyServerLogAlert(queryClient, storm);

    const call = vi.mocked(notifyBackground).mock.calls[0]?.[0];
    expect(call).toMatchObject({ id: 'server.log.alert:storm-1', severity: 'warning' });
    expect(call?.title).toContain('Chernarus Main');
    expect(call?.title).toContain('77');
  });

  it('keeps the 50 newest alerts of a server, newest first', () => {
    for (let i = 0; i < 55; i += 1) {
      applyServerLogAlert(queryClient, { ...storm, id: `a-${i}` });
    }

    const alerts = queryClient.getQueryData<ServerLogAlertsResponseDto>(
      serverQueries.logAlerts('srv-1').queryKey,
    )?.alerts;
    expect(alerts).toHaveLength(50);
    expect(alerts?.[0]?.id).toBe('a-54');
    expect(alerts?.[49]?.id).toBe('a-5');
  });
});
