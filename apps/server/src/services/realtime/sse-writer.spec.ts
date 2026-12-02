import type { FastifyReply } from 'fastify';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { formatSseEvent, openSseResponse, SSE_HEARTBEAT_MS, SSE_PING } from './sse-writer';

class FakeRaw extends EventEmitter {
  writableEnded = false;
  destroyed = false;
  readonly chunks: string[] = [];
  writeHead = vi.fn();
  end = vi.fn(() => {
    this.writableEnded = true;
  });

  write(chunk: string) {
    this.chunks.push(chunk);
  }
}

function fakeReply() {
  const raw = new FakeRaw();
  const reply = { raw, hijack: vi.fn() } as unknown as FastifyReply;
  return { reply, raw };
}

describe('sse-writer constants and formatSseEvent (R-HELP-2)', () => {
  it('keeps the 15 second heartbeat and the ping comment', () => {
    expect(SSE_HEARTBEAT_MS).toBe(15_000);
    expect(SSE_PING).toBe(': ping\n\n');
  });

  it('formats an event with its JSON data', () => {
    expect(formatSseEvent('server.status', { status: 'RUNNING', online: true })).toBe(
      'event: server.status\ndata: {"status":"RUNNING","online":true}\n\n',
    );
  });
});

describe('openSseResponse (R-HELP-2)', () => {
  it('hijacks the reply exactly once', () => {
    const { reply } = fakeReply();

    openSseResponse(reply, ': connected\n\n');

    expect(reply.hijack).toHaveBeenCalledTimes(1);
  });

  it('writes status 200 with the stream and security headers, byte for byte', () => {
    const { reply, raw } = fakeReply();

    openSseResponse(reply, ': connected\n\n');

    expect(raw.writeHead).toHaveBeenCalledTimes(1);
    expect(raw.writeHead).toHaveBeenCalledWith(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
  });

  it('writes the greeting first', () => {
    const { reply, raw } = fakeReply();

    openSseResponse(reply, ': connected client=abc\n\n');

    expect(raw.chunks).toEqual([': connected client=abc\n\n']);
  });

  it('writes chunks to the response', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');

    sse.write('chunk');

    expect(raw.chunks).toEqual(['hi\n\n', 'chunk']);
  });

  it('does not write to an ended response', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');
    raw.writableEnded = true;

    sse.write('x');

    expect(raw.chunks).toEqual(['hi\n\n']);
  });

  it('does not write to a destroyed response', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');
    raw.destroyed = true;

    sse.write('x');

    expect(raw.chunks).toEqual(['hi\n\n']);
  });

  it('ends the response once and not again when it already ended', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');

    sse.end();
    sse.end();

    expect(raw.end).toHaveBeenCalledTimes(1);
  });

  it('runs onClose listeners when the response closes', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');
    const listener = vi.fn();
    sse.onClose(listener);

    raw.emit('close');

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('runs onClose listeners when the response errors', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');
    const listener = vi.fn();
    sse.onClose(listener);

    raw.emit('error', new Error('reset'));

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('runs onClose listeners once when both close and error fire', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');
    const listener = vi.fn();
    sse.onClose(listener);

    raw.emit('error', new Error('reset'));
    raw.emit('close');

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('runs every registered onClose listener', () => {
    const { reply, raw } = fakeReply();
    const sse = openSseResponse(reply, 'hi\n\n');
    const first = vi.fn();
    const second = vi.fn();
    sse.onClose(first);
    sse.onClose(second);

    raw.emit('close');

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
