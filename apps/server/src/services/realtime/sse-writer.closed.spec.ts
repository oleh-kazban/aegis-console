import type { FastifyReply } from 'fastify';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { openSseResponse } from './sse-writer';

class FakeRaw extends EventEmitter {
  writableEnded = false;
  destroyed = false;
  socket: { destroyed: boolean } | null = { destroyed: false };
  readonly chunks: string[] = [];
  writeHead = vi.fn();
  end = vi.fn();
  write(chunk: string) {
    this.chunks.push(chunk);
  }
}

const open = (raw: FakeRaw) =>
  openSseResponse({ raw, hijack: vi.fn() } as unknown as FastifyReply, ': hi\n\n');

describe('openSseResponse for a client that is already gone (SR-6)', () => {
  it('runs a close listener at once when the response is destroyed', () => {
    const raw = new FakeRaw();
    raw.destroyed = true;
    const sse = open(raw);
    const listener = vi.fn();

    sse.onClose(listener);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(raw.chunks).toEqual([]);
  });

  it('runs a close listener at once when only the socket is destroyed', () => {
    const raw = new FakeRaw();
    raw.socket = { destroyed: true };
    const listener = vi.fn();

    open(raw).onClose(listener);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps a listener for an open response until it closes, and runs it once', () => {
    const raw = new FakeRaw();
    const listener = vi.fn();
    open(raw).onClose(listener);
    expect(listener).not.toHaveBeenCalled();

    raw.emit('close');
    raw.emit('close');

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('treats a response without a socket as open', () => {
    const raw = new FakeRaw();
    raw.socket = null;
    const listener = vi.fn();

    open(raw).onClose(listener);

    expect(listener).not.toHaveBeenCalled();
    expect(raw.chunks).toEqual([': hi\n\n']);
  });
});
