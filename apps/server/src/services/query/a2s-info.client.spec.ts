import { createSocket, type Socket } from 'node:dgram';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { infoReply } from './__fixtures__/a2s-reply';
import { A2sQueryError } from './a2s-info';
import { queryA2sInfo } from './a2s-info.client';

const CHALLENGE = Buffer.from([0xde, 0xad, 0xbe, 0xef]);
const CHALLENGE_REPLY = Buffer.concat([Buffer.from([0xff, 0xff, 0xff, 0xff, 0x41]), CHALLENGE]);

let server: Socket | null = null;

/** A UDP server on a free local port that answers each request with `reply(request, count)`. */
async function fakeServer(reply: (request: Buffer, count: number) => Buffer | null) {
  const requests: Buffer[] = [];
  const socket = createSocket('udp4');
  server = socket;
  socket.on('message', (request, remote) => {
    requests.push(request);
    const answer = reply(request, requests.length);
    if (answer) socket.send(answer, remote.port, remote.address);
  });
  await new Promise<void>(resolve => socket.bind(0, '127.0.0.1', resolve));
  return { port: (socket.address() as AddressInfo).port, requests };
}

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error as A2sQueryError;
  }
  throw new Error('expected the query to fail');
};

describe('queryA2sInfo', () => {
  afterEach(() => {
    server?.close();
    server = null;
  });

  it('returns the info and the round trip', async () => {
    const { port, requests } = await fakeServer(() => infoReply());

    const info = await queryA2sInfo({ host: '127.0.0.1', port });

    expect(info).toMatchObject({ name: 'Namalsk Hardcore', players: 12, maxPlayers: 60 });
    expect(info.rttMs).toBeGreaterThanOrEqual(0);
    expect(requests).toHaveLength(1);
  });

  it('answers the challenge by repeating the request with it', async () => {
    const { port, requests } = await fakeServer((request, count) => {
      if (count === 1) return CHALLENGE_REPLY;
      return request.subarray(-4).equals(CHALLENGE) ? infoReply() : null;
    });

    const info = await queryA2sInfo({ host: '127.0.0.1', port });

    expect(info.map).toBe('namalsk');
    expect(requests).toHaveLength(2);
    expect(requests[1].subarray(-4)).toEqual(CHALLENGE);
  });

  it('fails with TIMEOUT when the server stays silent', async () => {
    const { port } = await fakeServer(() => null);

    const error = await failure(queryA2sInfo({ host: '127.0.0.1', port, timeoutMs: 80 }));

    expect(error).toBeInstanceOf(A2sQueryError);
    expect(error.code).toBe('TIMEOUT');
  });

  it('fails with BAD_RESPONSE on garbage, and on a second challenge', async () => {
    const garbage = await fakeServer(() => Buffer.from('hello'));
    expect((await failure(queryA2sInfo({ host: '127.0.0.1', port: garbage.port }))).code).toBe(
      'BAD_RESPONSE',
    );
    server?.close();

    const loop = await fakeServer(() => CHALLENGE_REPLY);
    expect((await failure(queryA2sInfo({ host: '127.0.0.1', port: loop.port }))).code).toBe(
      'BAD_RESPONSE',
    );
    expect(loop.requests).toHaveLength(2);
  });

  it('fails with UNREACHABLE when nothing listens on the port', async () => {
    const { port } = await fakeServer(() => null);
    server?.close();
    server = null;

    const error = await failure(queryA2sInfo({ host: '127.0.0.1', port, timeoutMs: 1000 }));

    // Linux and Windows report the refused port; some hosts drop it silently.
    expect(['UNREACHABLE', 'TIMEOUT']).toContain(error.code);
  });
});
