/**
 * The reply to the BattlEye `players` command (DSM-00194). The format is assumed, not captured
 * from a real DayZ server: a capture changes this file and its fixtures only.
 */

const TITLE_LINE = /^Players on server:\s*$/;
const HEADER_LINE = /^\s*\[#\]\s+\[IP Address\]:\[Port\]\s+\[Ping\]\s+\[GUID\]\s+\[Name\]\s*$/;
const RULE_LINE = /^-+\s*$/;
const FOOTER_LINE = /^\((\d+) players? in total\)\s*$/;
// slot, IP, port, ping, GUID field, name
const PLAYER_LINE =
  /^\s*(\d{1,3})\s+((?:\d{1,3}\.){3}\d{1,3}):\d{1,5}\s+(-?\d{1,6})\s+(\S+)\s+(\S(?:.*\S)?)\s*$/;
// A GUID with an optional verification flag, or `-` before there is one.
const GUID_FIELD = /^(?:([0-9a-fA-F]{32})(?:\((?:OK|\?)\))?|-)$/;
const LOBBY_SUFFIX = ' (Lobby)';

export interface RconPlayer {
  slot: number;
  name: string;
  guid: string | null;
  ip: string;
  ping: number | null;
  lobby: boolean;
}

function parsePlayerLine(line: string): RconPlayer | null {
  const match = PLAYER_LINE.exec(line);
  const guid = match && GUID_FIELD.exec(match[4]);
  if (!match || !guid) {
    return null;
  }
  const [, slot, ip, ping, , name] = match;
  const lobby = name.endsWith(LOBBY_SUFFIX);
  return {
    slot: Number(slot),
    name: lobby ? name.slice(0, -LOBBY_SUFFIX.length).trimEnd() : name,
    guid: guid[1] ?? null,
    ip,
    ping: ping.startsWith('-') ? null : Number(ping),
    lobby,
  };
}

/**
 * All or nothing: `null` means the reply is not fully recognised, so it is never mistaken for an
 * empty or shorter list. The text comes from the network; this never throws.
 */
export function parsePlayersResponse(text: string): RconPlayer[] | null {
  const lines = text.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  if (lines.length < 4) {
    return null;
  }
  const [title, header, rule] = lines;
  const footer = FOOTER_LINE.exec(lines[lines.length - 1]);
  if (!TITLE_LINE.test(title) || !HEADER_LINE.test(header) || !RULE_LINE.test(rule) || !footer) {
    return null;
  }

  const players: RconPlayer[] = [];
  const slots = new Set<number>();
  for (const line of lines.slice(3, -1)) {
    const player = parsePlayerLine(line);
    if (!player || slots.has(player.slot)) {
      return null;
    }
    slots.add(player.slot);
    players.push(player);
  }
  return players.length === Number(footer[1]) ? players : null;
}
