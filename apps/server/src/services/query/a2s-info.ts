/**
 * Steam A2S_INFO wire format (Valve "Server Queries"): the request, the challenge reply and
 * the info reply. Pure functions over buffers; the socket lives in `a2s-info.client.ts`.
 */

export type A2sErrorCode = 'TIMEOUT' | 'UNREACHABLE' | 'BAD_RESPONSE';

/** A failed query: the server did not answer, refused, or answered with something else. */
export class A2sQueryError extends Error {
  constructor(
    readonly code: A2sErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'A2sQueryError';
  }
}

export interface A2sInfo {
  name: string;
  map: string;
  players: number;
  maxPlayers: number;
  bots: number;
  version: string;
  passwordProtected: boolean;
  vac: boolean;
  /** The server's tag string; DayZ puts its settings there. Empty when the server sends none. */
  keywords: string;
  /** Round trip of the exchange that returned the info, in milliseconds. */
  rttMs: number;
}

export type A2sReply =
  { kind: 'challenge'; challenge: Buffer } | { kind: 'info'; info: Omit<A2sInfo, 'rttMs'> };

const HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const REQUEST_TAIL = Buffer.from('TSource Engine Query\0', 'latin1');
const CHALLENGE_BYTE = 0x41; // 'A'
const INFO_BYTE = 0x49; // 'I'
const EDF_KEYWORDS = 0x20;
const EDF_SPECTATOR = 0x40;
const EDF_STEAM_ID = 0x10;
const EDF_PORT = 0x80;

export function buildInfoRequest(challenge?: Buffer): Buffer {
  return Buffer.concat(challenge ? [HEADER, REQUEST_TAIL, challenge] : [HEADER, REQUEST_TAIL]);
}

/** Sequential reader that raises a typed error instead of reading past the packet. */
class Reader {
  private offset = 0;

  constructor(private readonly buffer: Buffer) {}

  byte(): number {
    this.need(1);
    return this.buffer[this.offset++];
  }

  skip(length: number): void {
    this.need(length);
    this.offset += length;
  }

  bytes(length: number): Buffer {
    this.need(length);
    const slice = this.buffer.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  /** A zero-terminated string; DayZ names may contain UTF-8. */
  string(): string {
    const end = this.buffer.indexOf(0, this.offset);
    if (end === -1) {
      throw new A2sQueryError('BAD_RESPONSE', 'Unterminated string in the A2S reply.');
    }
    const text = this.buffer.toString('utf8', this.offset, end);
    this.offset = end + 1;
    return text;
  }

  get remaining(): number {
    return this.buffer.length - this.offset;
  }

  private need(length: number): void {
    if (this.remaining < length) {
      throw new A2sQueryError('BAD_RESPONSE', 'The A2S reply ends too early.');
    }
  }
}

export function parseInfoReply(packet: Buffer): A2sReply {
  if (packet.length < 5 || !packet.subarray(0, 4).equals(HEADER)) {
    // shortcut: split replies (header -2) are not reassembled; A2S_INFO fits one packet in practice.
    throw new A2sQueryError('BAD_RESPONSE', 'Not a single-packet A2S reply.');
  }
  const reader = new Reader(packet.subarray(4));
  const type = reader.byte();

  if (type === CHALLENGE_BYTE) {
    return { kind: 'challenge', challenge: Buffer.from(reader.bytes(4)) };
  }
  if (type !== INFO_BYTE) {
    throw new A2sQueryError('BAD_RESPONSE', `Unexpected A2S reply type 0x${type.toString(16)}.`);
  }

  reader.skip(1); // protocol
  const name = reader.string();
  const map = reader.string();
  reader.string(); // folder
  reader.string(); // game
  reader.skip(2); // app id
  const players = reader.byte();
  const maxPlayers = reader.byte();
  const bots = reader.byte();
  reader.skip(2); // server type, environment
  const passwordProtected = reader.byte() === 1;
  const vac = reader.byte() === 1;
  const version = reader.string();

  // The extra data flag is optional; older servers end the packet here.
  let keywords = '';
  if (reader.remaining > 0) {
    const edf = reader.byte();
    if (edf & EDF_PORT) reader.skip(2);
    if (edf & EDF_STEAM_ID) reader.skip(8);
    if (edf & EDF_SPECTATOR) {
      reader.skip(2);
      reader.string();
    }
    if (edf & EDF_KEYWORDS) keywords = reader.string();
  }

  return {
    kind: 'info',
    info: { name, map, players, maxPlayers, bots, version, passwordProtected, vac, keywords },
  };
}
