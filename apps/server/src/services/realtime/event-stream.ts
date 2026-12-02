import type { FastifyReply } from 'fastify';

import { formatSseEvent, openSseResponse, SSE_HEARTBEAT_MS, SSE_PING } from './sse-writer';

export const EVENT_STREAM_HEARTBEAT_MS = SSE_HEARTBEAT_MS;

export interface EventStream {
  send: (event: string, data: unknown) => void;
  /** Runs once when the client disconnects (or the stream is ended). */
  onClose: (listener: () => void) => void;
  /** Ends the response; the close listeners then run. */
  end: () => void;
}

/**
 * Opens a dedicated server-sent events response for one client (DSM-00206), as opposed to the
 * broadcast hub: the caller owns the reply (`reply.hijack()` is called here).
 */
export function openEventStream(
  reply: FastifyReply,
  heartbeatMs = EVENT_STREAM_HEARTBEAT_MS,
): EventStream {
  const sse = openSseResponse(reply, ': connected\n\n');
  const heartbeat = setInterval(() => sse.write(SSE_PING), heartbeatMs);
  heartbeat.unref();
  sse.onClose(() => clearInterval(heartbeat));

  return {
    send: (event, data) => sse.write(formatSseEvent(event, data)),
    onClose: sse.onClose,
    end: sse.end,
  };
}
