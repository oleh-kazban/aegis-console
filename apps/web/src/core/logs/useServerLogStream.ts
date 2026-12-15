import { useEffect, useRef, useState } from 'react';

import { apiClient } from '@aegis/api-client';
import {
  LOG_LINES_EVENT,
  LOG_ROTATED_EVENT,
  type ServerLogKind,
  type ServerLogLinesEventDto,
  serverLogLinesEventSchema,
  type ServerLogRotatedEventDto,
  serverLogRotatedEventSchema,
} from '@aegis/api-contracts';

import { requestSseTicket } from '../realtime/sse-ticket';

export type LogStreamStatus = 'idle' | 'connecting' | 'live' | 'reconnecting';

export interface UseServerLogStreamOptions {
  serverId: string;
  kind: ServerLogKind;
  /** Currently tailed file name, or `null` while waiting for the first file to appear. */
  file: string | null;
  /** Byte offset from the initial tail load. */
  initialOffset: number;
  /** Only stream while viewing the live active log (false for historical files or while loading). */
  enabled: boolean;
  onLines: (event: ServerLogLinesEventDto) => void;
  onRotated?: (event: ServerLogRotatedEventDto) => void;
}

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 10_000;

/**
 * Streams live lines and restart rollover events (`log.lines`, `log.rotated`) for one server log
 * tab over SSE using single-use tickets (DSM-00206, DSM-00209). Reconnects with bounded backoff
 * from the latest received byte offset and tears down deterministically on disable/unmount.
 */
export function useServerLogStream({
  serverId,
  kind,
  file,
  initialOffset,
  enabled,
  onLines,
  onRotated,
}: UseServerLogStreamOptions): { status: LogStreamStatus } {
  const active = enabled && Boolean(serverId);
  const [streamStatus, setStreamStatus] = useState<Exclude<LogStreamStatus, 'idle'>>('connecting');

  const onLinesRef = useRef(onLines);
  const onRotatedRef = useRef(onRotated);
  useEffect(() => {
    onLinesRef.current = onLines;
    onRotatedRef.current = onRotated;
  });

  useEffect(() => {
    if (!active) {
      return;
    }

    let disposed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let backoffMs = INITIAL_BACKOFF_MS;
    const cursor = { file, offset: initialOffset };

    const closeSource = () => {
      if (source) {
        source.close();
        source = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || retryTimer !== null) {
        return;
      }
      setStreamStatus('reconnecting');
      const delay = backoffMs;
      backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connect();
      }, delay);
    };

    const connect = async () => {
      const ticket = await requestSseTicket();
      if (disposed) {
        return;
      }
      if (!ticket) {
        scheduleReconnect();
        return;
      }

      const url = apiClient.servers.getLogStreamUrl(serverId, kind, {
        ticket,
        file: cursor.file ?? undefined,
        from: cursor.offset,
      });

      const es = new EventSource(url);
      source = es;

      es.addEventListener('open', () => {
        if (disposed) return;
        backoffMs = INITIAL_BACKOFF_MS;
        setStreamStatus('live');
      });

      es.addEventListener(LOG_LINES_EVENT, (raw: Event) => {
        if (disposed) return;
        const message = raw as MessageEvent<string>;
        try {
          const parsed = serverLogLinesEventSchema.safeParse(JSON.parse(message.data));
          if (!parsed.success) return;
          cursor.file = parsed.data.file;
          cursor.offset = parsed.data.offset;
          onLinesRef.current(parsed.data);
        } catch {
          // Ignore malformed SSE frames.
        }
      });

      es.addEventListener(LOG_ROTATED_EVENT, (raw: Event) => {
        if (disposed) return;
        const message = raw as MessageEvent<string>;
        try {
          const parsed = serverLogRotatedEventSchema.safeParse(JSON.parse(message.data));
          if (!parsed.success) return;
          cursor.file = parsed.data.file.name;
          cursor.offset = 0;
          onRotatedRef.current?.(parsed.data);
        } catch {
          // Ignore malformed SSE frames.
        }
      });

      es.addEventListener('error', () => {
        if (disposed) return;
        closeSource();
        scheduleReconnect();
      });
    };

    void connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      closeSource();
    };
  }, [active, serverId, kind, file, initialOffset]);

  return { status: active ? streamStatus : 'idle' };
}
