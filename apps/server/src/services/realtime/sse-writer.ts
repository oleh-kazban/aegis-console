import type { FastifyReply } from 'fastify';

import { SECURITY_HEADERS } from '../../app/security-headers';

/** Heartbeat comment interval: keeps proxies from closing an idle stream. */
export const SSE_HEARTBEAT_MS = 15_000;
export const SSE_PING = ': ping\n\n';

export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface SseResponse {
  write: (chunk: string) => void;
  end: () => void;
  /** Runs once when the response closes or errors; at once if it is already closed. */
  onClose: (listener: () => void) => void;
}

/** Takes over the reply (`reply.hijack()`), writes the SSE headers and the greeting. */
export function openSseResponse(reply: FastifyReply, greeting: string): SseResponse {
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    ...SECURITY_HEADERS,
  });
  const write = (chunk: string) => {
    if (!raw.writableEnded && !raw.destroyed) {
      raw.write(chunk);
    }
  };
  write(greeting);

  const listeners: (() => void)[] = [];
  let closed = raw.destroyed || raw.socket?.destroyed === true;
  const close = () => {
    if (closed) return;
    closed = true;
    for (const listener of listeners) {
      listener();
    }
  };
  raw.on('close', close);
  raw.on('error', close);

  return {
    write,
    end: () => {
      if (!raw.writableEnded) {
        raw.end();
      }
    },
    onClose: listener => {
      if (closed) listener();
      else listeners.push(listener);
    },
  };
}
