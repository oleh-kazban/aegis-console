import { RotateCw, Square } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  type AppLocale,
  defaultRestartWarning,
  defaultStopWarning,
  type ServerDetailDto,
  type StopServerRequestDto,
} from '@aegis/api-contracts';
import type { NotificationCode } from '@aegis/web/core';

/**
 * A graceful stop on its own, or the stop part of a restart (DSM-00171 / DSM-00172). The kind
 * is also the dictionary group of its wording: `maintenance.stop.*` and `maintenance.restart.*`.
 */
export type GracefulStopKind = 'stop' | 'restart';

export interface GracefulStopCopy {
  icon: typeof Square;
  defaultWarning: (delaySec: number, language: AppLocale) => string;
  requested: NotificationCode;
  scheduled: NotificationCode;
  cancelled: NotificationCode;
  request: (serverId: string, request: StopServerRequestDto) => Promise<ServerDetailDto>;
}

/** Everything except the wording that differs between the Stop and the Restart tile and dialog. */
export const GRACEFUL_STOP_COPY: Record<GracefulStopKind, GracefulStopCopy> = {
  stop: {
    icon: Square,
    defaultWarning: defaultStopWarning,
    requested: 'SERVER_STOP_REQUESTED',
    scheduled: 'SERVER_STOP_SCHEDULED',
    cancelled: 'SERVER_STOP_CANCELLED',
    request: (serverId, request) => apiClient.servers.stop(serverId, request),
  },
  restart: {
    icon: RotateCw,
    defaultWarning: defaultRestartWarning,
    requested: 'SERVER_RESTART_REQUESTED',
    scheduled: 'SERVER_RESTART_SCHEDULED',
    cancelled: 'SERVER_RESTART_CANCELLED',
    request: (serverId, request) => apiClient.servers.restart(serverId, request),
  },
};
