import { describe, expect, it } from 'vitest';

// Every reply here is assumed, not captured from a real DayZ server.
import {
  EMPTY_REPLY,
  GUID_A,
  PARSED_PLAYERS,
  PLAYER_ROWS,
  PLAYERS_REPLY,
  playersReply,
} from './__fixtures__/players-replies';
import { parsePlayersResponse } from './players';

const ROW = PLAYER_ROWS[0] as string;

describe('parsePlayersResponse (assumed reply format)', () => {
  it('reads every player, with odd names, a missing GUID or ping and the lobby marker', () => {
    expect(parsePlayersResponse(PLAYERS_REPLY)).toEqual(PARSED_PLAYERS);
  });

  it('accepts CRLF line ends and trailing empty lines', () => {
    expect(parsePlayersResponse(`${PLAYERS_REPLY.replace(/\n/g, '\r\n')}\r\n\r\n`)).toEqual(
      PARSED_PLAYERS,
    );
  });

  it('accepts a footer in the singular', () => {
    const reply = playersReply([ROW]).replace('players in total', 'player in total');
    expect(parsePlayersResponse(reply)).toHaveLength(1);
  });

  it('returns an empty list for a recognised reply with zero players', () => {
    expect(parsePlayersResponse(EMPTY_REPLY)).toEqual([]);
  });

  it.each([
    ['empty text', ''],
    ['blank text', '\n\n'],
    ['an unrelated text', 'Unknown command'],
    ['an unknown title', PLAYERS_REPLY.replace('Players on server:', 'Admins on server:')],
    ['an unknown header', PLAYERS_REPLY.replace('[GUID]', '[BE GUID]')],
    ['no dash rule', PLAYERS_REPLY.replace(/^-+$/m, '')],
    ['an unknown footer', PLAYERS_REPLY.replace('players in total', 'players online')],
    ['a missing footer', PLAYERS_REPLY.slice(0, PLAYERS_REPLY.lastIndexOf('\n'))],
    ['text after the footer', `${PLAYERS_REPLY}\nmore`],
    ['a footer count above the rows', playersReply([ROW], 2)],
    ['a footer count below the rows', playersReply(PLAYER_ROWS, 3)],
    ['no rows but a count of one', playersReply([], 1)],
  ])('returns null for %s', (_label, text) => {
    expect(parsePlayersResponse(text)).toBeNull();
  });

  it.each([
    ['garbage', 'not a player'],
    ['no name', `3 192.0.2.10:2304 32 ${GUID_A}(OK)`],
    ['no port', `3 192.0.2.10 32 ${GUID_A}(OK) Name`],
    ['a short GUID', `3 192.0.2.10:2304 32 ${GUID_A.slice(1)}(OK) Name`],
    ['a non-hex GUID', `3 192.0.2.10:2304 32 ${'g'.repeat(32)} Name`],
    ['an unknown GUID flag', `3 192.0.2.10:2304 32 ${GUID_A}(BAD) Name`],
    ['a non-numeric ping', `3 192.0.2.10:2304 fast ${GUID_A}(OK) Name`],
    ['the slot of another row', `0 192.0.2.12:2304 32 ${GUID_A}(OK) Name`],
  ])('rejects the whole reply when one line has %s', (_label, line) => {
    expect(parsePlayersResponse(playersReply([ROW, line]))).toBeNull();
  });

  it('keeps markup and control text in a name as plain text', () => {
    const name = '<img src=x onerror=alert(1)> \u202Eabc';
    const reply = playersReply([`0 192.0.2.10:2304 5 - ${name}`]);
    expect(parsePlayersResponse(reply)?.[0]?.name).toBe(name);
  });
});
