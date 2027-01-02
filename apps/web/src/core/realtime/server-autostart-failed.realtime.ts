import type { QueryClient } from '@tanstack/react-query';

import { serverAutoStartFailedEventSchema, type ServerSummaryDto } from '@aegis/api-contracts';

import { i18n } from '../i18n';
import { notifyBackground } from '../notifications/notify';
import { serverQueryKeys } from '../server/server.queries';

/**
 * Applies `server.autostart.failed` (DSM-00417/00418): a bell entry, no toast. The status text
 * arrives with `server.status.changed`. Invalid payloads are ignored.
 */
export function applyServerAutoStartFailed(queryClient: QueryClient, data: unknown): void {
  const parsed = serverAutoStartFailedEventSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }
  const { serverId, reason } = parsed.data;
  const name = queryClient
    .getQueryData<ServerSummaryDto[]>(serverQueryKeys.list())
    ?.find(server => server.id === serverId)?.name;
  const key = reason === 'gave_up' ? 'autoRestartGaveUp' : 'autoStartFailed';
  notifyBackground({
    id: `server.autostart.failed:${serverId}`,
    title: name
      ? i18n.t(`shell.serverEvents.${key}.title`, { name })
      : i18n.t(`shell.serverEvents.${key}.titleNoName`),
    description: i18n.t(`serverAutoStart.body.${reason}`),
    severity: 'danger',
  });
}
