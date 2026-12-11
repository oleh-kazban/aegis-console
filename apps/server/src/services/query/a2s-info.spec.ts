import { describe, expect, it } from 'vitest';

import { infoReply } from './__fixtures__/a2s-reply';
import { A2sQueryError, buildInfoRequest, parseInfoReply } from './a2s-info';

const HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const z = (text: string) => Buffer.from(`${text}\0`, 'utf8');

describe('buildInfoRequest', () => {
  it('is the A2S_INFO request, with the challenge appended when there is one', () => {
    const plain = buildInfoRequest();
    expect(plain.subarray(0, 5)).toEqual(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x54]));
    expect(plain.toString('latin1', 5)).toBe('Source Engine Query\0');

    const challenge = Buffer.from([1, 2, 3, 4]);
    expect(buildInfoRequest(challenge).subarray(plain.length)).toEqual(challenge);
  });
});

describe('parseInfoReply', () => {
  it('reads the server facts', () => {
    expect(parseInfoReply(infoReply())).toEqual({
      kind: 'info',
      info: {
        name: 'Namalsk Hardcore',
        map: 'namalsk',
        players: 12,
        maxPlayers: 60,
        bots: 0,
        version: '1.26.158',
        passwordProtected: true,
        vac: true,
        keywords: '',
      },
    });
  });

  it('reads the keywords after the port, Steam id and spectator fields', () => {
    const extra = Buffer.concat([
      Buffer.from([0x80 | 0x10 | 0x40 | 0x20]),
      Buffer.from([0x0e, 0x09]), // port
      Buffer.alloc(8), // steam id
      Buffer.from([0x00, 0x00]),
      z('spectator'),
      z('battleye,no3rd,dayz1.26'),
    ]);

    const reply = parseInfoReply(infoReply(extra));

    expect(reply.kind === 'info' && reply.info.keywords).toBe('battleye,no3rd,dayz1.26');
  });

  it('reads a challenge', () => {
    const reply = parseInfoReply(Buffer.concat([HEADER, Buffer.from([0x41, 9, 8, 7, 6])]));

    expect(reply).toEqual({ kind: 'challenge', challenge: Buffer.from([9, 8, 7, 6]) });
  });

  it.each([
    ['too short', Buffer.from([0xff, 0xff])],
    ['a split packet', Buffer.concat([Buffer.from([0xfe, 0xff, 0xff, 0xff]), Buffer.from([0x49])])],
    ['an unknown type', Buffer.concat([HEADER, Buffer.from([0x45])])],
    ['a cut-off info reply', infoReply().subarray(0, 20)],
    [
      'an unterminated string',
      Buffer.concat([HEADER, Buffer.from([0x49, 17]), Buffer.from('abc')]),
    ],
    ['a short challenge', Buffer.concat([HEADER, Buffer.from([0x41, 1, 2])])],
  ])('rejects %s with BAD_RESPONSE', (_name, packet) => {
    expect(() => parseInfoReply(packet)).toThrow(A2sQueryError);
    try {
      parseInfoReply(packet);
    } catch (error) {
      expect((error as A2sQueryError).code).toBe('BAD_RESPONSE');
    }
  });
});
