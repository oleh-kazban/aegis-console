import type {
  AdmCoordsDto,
  AdmEventType,
  AdmPlayerRefDto,
  ServerAdmEventDto,
} from '@aegis/api-contracts';

const CLOCK_PREFIX = /^\s*(\d{1,2}:\d{2}:\d{2}(?:\.\d+)?)\s*\|\s*/;
const CHAT_LINE = /^Chat\("([^"]+)"\(id=([^)]+)\)\):\s?(.*)$/;
const PLAYER_PREFIX = /^Player\s+"([^"]+)"\s*/;
const CONNECT_REST = /^is connected\s+\(id=([^)]+)\)/;
const DISCONNECT_REST = /^\(id=([^)]+)\)\s+has been disconnected/;
const PLAYER_META_PREFIX = /^(?:\(DEAD\)\s*)?\(id=([^)\s]+)(?:\s+pos=<([^>]+)>)?\)\s*/;
const HP_PREFIX = /^\[HP:\s*[-\d.]+\]\s*/;
const OTHER_PLAYER_PREFIX = /^Player\s+"([^"]+)"\s+\(id=([^)\s]+)(?:\s+pos=<([^>]+)>)?\)\s*/;
const ZONE_DAMAGE_MATCH = /into\s+([^\s(]+)(?:\([^)]*\))?\s+for\s+([-\d.]+)\s+damage/;
const FROM_METERS_MATCH = /\bfrom\s+([-\d.]+)\s+meters/;

function parseCoords(raw: string | undefined): AdmCoordsDto | null {
  if (!raw) return null;
  const parts = raw.split(',').map(part => Number(part.trim()));
  if (parts.length !== 3 || parts.some(value => !Number.isFinite(value))) {
    return null;
  }
  return { x: parts[0], y: parts[1], z: parts[2] };
}

function makeBaseEvent(params: {
  lineNumber: number;
  timestamp: string | null;
  type: AdmEventType;
  player: AdmPlayerRefDto;
  raw: string;
}): ServerAdmEventDto {
  return {
    ...params,
    otherPlayer: null,
    subject: null,
    weapon: null,
    damage: null,
    zone: null,
    distance: null,
    message: null,
  };
}

function extractWeapon(tail: string): string | null {
  const marker = ' with ';
  const idx = tail.indexOf(marker);
  if (idx === -1) return null;
  const afterWith = tail.slice(idx + marker.length);
  const fromIdx = afterWith.indexOf(' from ');
  const slice = fromIdx === -1 ? afterWith : afterWith.slice(0, fromIdx);
  const parenIdx = slice.indexOf('(');
  const clean = (parenIdx === -1 ? slice : slice.slice(0, parenIdx)).trim();
  return clean.length > 0 ? clean : null;
}

function parseCombatDetails(rest: string): {
  otherPlayer: AdmPlayerRefDto | null;
  subject: string | null;
  weapon: string | null;
  damage: number | null;
  zone: string | null;
  distance: number | null;
} {
  let otherPlayer: AdmPlayerRefDto | null = null;
  let subject: string | null = null;
  let tail = rest;

  const attackerMatch = OTHER_PLAYER_PREFIX.exec(rest);
  if (attackerMatch) {
    otherPlayer = {
      name: attackerMatch[1],
      uid: attackerMatch[2],
      coords: parseCoords(attackerMatch[3]),
    };
    tail = rest.slice(attackerMatch[0].length);
  } else {
    const firstToken = /^([^\s(]+)/.exec(rest)?.[1];
    subject = firstToken ?? null;
  }

  const zoneDamage = ZONE_DAMAGE_MATCH.exec(tail);
  const zone = zoneDamage?.[1] ?? null;
  const damage = zoneDamage ? Number(zoneDamage[2]) : null;
  const weapon = extractWeapon(` ${tail}`);
  const distanceRaw = FROM_METERS_MATCH.exec(tail)?.[1];
  const distance = distanceRaw !== undefined ? Number(distanceRaw) : null;

  return {
    otherPlayer,
    subject,
    weapon,
    damage: damage !== null && Number.isFinite(damage) ? damage : null,
    zone,
    distance: distance !== null && Number.isFinite(distance) ? distance : null,
  };
}

function parseActionRest(
  body: string,
  base: { lineNumber: number; timestamp: string | null; player: AdmPlayerRefDto; raw: string },
): ServerAdmEventDto | null {
  const rest = body.replace(HP_PREFIX, '').trim();
  if (rest.length === 0) {
    return makeBaseEvent({ ...base, type: 'position' });
  }
  if (rest.startsWith('killed by ')) {
    const details = parseCombatDetails(rest.slice('killed by '.length));
    return { ...makeBaseEvent({ ...base, type: 'kill' }), ...details };
  }
  if (rest.startsWith('hit by ')) {
    const details = parseCombatDetails(rest.slice('hit by '.length));
    return { ...makeBaseEvent({ ...base, type: 'hit' }), ...details };
  }
  if (rest.startsWith('committed suicide')) {
    return makeBaseEvent({ ...base, type: 'suicide' });
  }
  if (rest.startsWith('bled out') || rest.startsWith('died')) {
    return {
      ...makeBaseEvent({ ...base, type: 'died' }),
      subject: rest.startsWith('bled out') ? 'bled out' : 'died',
    };
  }
  if (rest.startsWith('built ')) {
    return {
      ...makeBaseEvent({ ...base, type: 'build' }),
      subject: rest.slice('built '.length).trim(),
    };
  }
  if (rest.startsWith('dismantled ')) {
    return {
      ...makeBaseEvent({ ...base, type: 'dismantle' }),
      subject: rest.slice('dismantled '.length).trim(),
    };
  }
  if (rest.startsWith('placed ')) {
    return {
      ...makeBaseEvent({ ...base, type: 'place' }),
      subject: rest.slice('placed '.length).trim(),
    };
  }
  return null;
}

/** Parses one DayZ `.ADM` line into a structured event, or `null` for non-event header/noise lines. */
export function parseAdmLine(line: string, lineNumber: number): ServerAdmEventDto | null {
  const clockMatch = CLOCK_PREFIX.exec(line);
  const timestamp = clockMatch?.[1] ?? null;
  const body = clockMatch ? line.slice(clockMatch[0].length) : line;

  const chatMatch = CHAT_LINE.exec(body);
  if (chatMatch) {
    return {
      ...makeBaseEvent({
        lineNumber,
        timestamp,
        type: 'chat',
        player: { name: chatMatch[1], uid: chatMatch[2], coords: null },
        raw: line,
      }),
      message: chatMatch[3],
    };
  }

  const playerMatch = PLAYER_PREFIX.exec(body);
  if (!playerMatch) {
    return null;
  }
  const playerName = playerMatch[1];
  const afterName = body.slice(playerMatch[0].length);

  const connectMatch = CONNECT_REST.exec(afterName);
  if (connectMatch) {
    return makeBaseEvent({
      lineNumber,
      timestamp,
      type: 'connect',
      player: { name: playerName, uid: connectMatch[1], coords: null },
      raw: line,
    });
  }

  const disconnectMatch = DISCONNECT_REST.exec(afterName);
  if (disconnectMatch) {
    return makeBaseEvent({
      lineNumber,
      timestamp,
      type: 'disconnect',
      player: { name: playerName, uid: disconnectMatch[1], coords: null },
      raw: line,
    });
  }

  const metaMatch = PLAYER_META_PREFIX.exec(afterName);
  if (!metaMatch) {
    return null;
  }
  const player: AdmPlayerRefDto = {
    name: playerName,
    uid: metaMatch[1],
    coords: parseCoords(metaMatch[2]),
  };
  return parseActionRest(afterName.slice(metaMatch[0].length), {
    lineNumber,
    timestamp,
    player,
    raw: line,
  });
}
