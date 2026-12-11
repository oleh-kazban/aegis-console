import { createSocket } from 'node:dgram';

import { type A2sInfo, A2sQueryError, buildInfoRequest, parseInfoReply } from './a2s-info';

export interface A2sQueryOptions {
  host: string;
  port: number;
  /** Total time for the whole exchange, challenge round included. @default 2000 */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 2000;

/**
 * Asks a server for its A2S_INFO over UDP (DSM-00189). The server may answer with a challenge
 * first; the request is then repeated once with it. Rejects with an `A2sQueryError`.
 */
export function queryA2sInfo({
  host,
  port,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: A2sQueryOptions): Promise<A2sInfo> {
  return new Promise((resolve, reject) => {
    // shortcut: IPv4 only; the console queries its own server on 127.0.0.1.
    const socket = createSocket('udp4');
    let sentAt = 0;
    let challenged = false;
    let done = false;

    const finish = (outcome: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      outcome();
    };
    const send = (challenge?: Buffer) => {
      sentAt = performance.now();
      socket.send(buildInfoRequest(challenge), error => {
        if (error) finish(() => reject(new A2sQueryError('UNREACHABLE', error.message)));
      });
    };

    const timer = setTimeout(
      () =>
        finish(() => reject(new A2sQueryError('TIMEOUT', `No A2S reply from ${host}:${port}.`))),
      timeoutMs,
    );

    // A connected UDP socket drops packets from other sources and reports ICMP "refused".
    socket.on('error', error =>
      finish(() => reject(new A2sQueryError('UNREACHABLE', error.message))),
    );
    socket.on('message', packet => {
      try {
        const reply = parseInfoReply(packet);
        if (reply.kind === 'info') {
          const rttMs = Math.round(performance.now() - sentAt);
          finish(() => resolve({ ...reply.info, rttMs }));
        } else if (challenged) {
          throw new A2sQueryError('BAD_RESPONSE', 'The server asked for a second challenge.');
        } else {
          challenged = true;
          send(reply.challenge);
        }
      } catch (error) {
        finish(() => reject(error));
      }
    });
    socket.connect(port, host, () => send());
  });
}
