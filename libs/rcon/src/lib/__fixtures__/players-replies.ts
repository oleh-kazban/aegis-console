/**
 * Replies to the BattlEye `players` command. ASSUMED, NOT CAPTURED: none of these comes from a real
 * DayZ server. They follow the format in the architecture spec and must be replaced or confirmed
 * with a capture. Names are made up and IPs are documentation addresses (RFC 5737).
 */

export const GUID_A = '0123456789abcdef0123456789abcdef';
export const GUID_B = 'FEDCBA9876543210FEDCBA9876543210';

const TITLE = 'Players on server:';
const HEADER = '[#] [IP Address]:[Port] [Ping] [GUID] [Name]';
const RULE = '--------------------------------------------------';

/** A reply around the given player lines; the footer count defaults to the number of lines. */
export function playersReply(rows: string[], count = rows.length): string {
  return [TITLE, HEADER, RULE, ...rows, `(${count} players in total)`].join('\n');
}

export const PLAYER_ROWS = [
  `0   192.0.2.10:2304       32   ${GUID_A}(OK)  Survivor One`,
  `1   198.51.100.7:50000    -1   -  [TAG] (medic) Two`,
  `2   203.0.113.200:2316    120  ${GUID_B}(?)  Тестовий Гравець 玩家`,
  `12  192.0.2.11:2304       0    ${GUID_A} Waiting Room (Lobby)`,
];

export const PARSED_PLAYERS = [
  { slot: 0, name: 'Survivor One', guid: GUID_A, ip: '192.0.2.10', ping: 32, lobby: false },
  { slot: 1, name: '[TAG] (medic) Two', guid: null, ip: '198.51.100.7', ping: null, lobby: false },
  {
    slot: 2,
    name: 'Тестовий Гравець 玩家',
    guid: GUID_B,
    ip: '203.0.113.200',
    ping: 120,
    lobby: false,
  },
  { slot: 12, name: 'Waiting Room', guid: GUID_A, ip: '192.0.2.11', ping: 0, lobby: true },
];

export const PLAYERS_REPLY = playersReply(PLAYER_ROWS);
export const EMPTY_REPLY = playersReply([]);
