import type { ServerLogKind } from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import { findNewestLogFile, LOG_KIND_CONFIG, readLogTail } from './server-log';

const INCIDENT_KINDS: readonly ServerLogKind[] = ['rpt', 'script', 'crash'];
const INCIDENT_MAX_LINES = 500;
const INCIDENT_MAX_BYTES = 256 * 1024;

const IPV4 = String.raw`(?:\d{1,3}\.){3}\d{1,3}`;
const IPV4_PATTERN = new RegExp(String.raw`\b${IPV4}\b`, 'g');
const HEX_GROUP = '[0-9a-f]{1,4}';
// Full, compressed and mapped IPv6 forms. A bare `hh:mm:ss` clock never matches (no `::`, not 8 groups).
const IPV6_ADDRESS = String.raw`(?:(?:${HEX_GROUP}:){7}${HEX_GROUP}|(?:${HEX_GROUP}(?::${HEX_GROUP}){0,6})?::(?:(?:${HEX_GROUP}:){0,6}(?:${IPV4}|${HEX_GROUP}))?)`;
const IPV6_PATTERN = new RegExp(
  String.raw`\[${IPV6_ADDRESS}\](?::\d{1,5})?|(?<![\w:])${IPV6_ADDRESS}(?![\w:])`,
  'gi',
);
// Key (by suffix or prefix: access_token, steam_password, passwordAdmin), optional closing quote of a
// JSON key, then a quoted, Bearer/Basic or bare value. Affixes are bounded to keep matching linear.
const SECRET_WORDS = 'password|passwd|secret|token|api[_-]?key|authorization|webhook';
const SECRET_KEY = String.raw`[\w-]{0,40}(?:${SECRET_WORDS})[\w-]{0,40}["']?`;
const SECRET_VALUE = String.raw`(?:(?:Bearer|Basic)\s+)?(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s;,"']+)`;
const SECRET_KV_PATTERN = new RegExp(String.raw`(${SECRET_KEY})\s*([=:])\s*${SECRET_VALUE}`, 'gi');
const DISCORD_WEBHOOK_PATTERN =
  /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\S+/gi;
// A user name may contain spaces when a path separator follows; otherwise it ends at a space.
const WINDOWS_USER_PATH =
  /[a-z]:[\\/]Users[\\/](?:[^\\/\r\n:*?"<>|]{1,32}(?=[\\/])|[^\\/\s:*?"<>|]+)/gi;
const POSIX_HOME_PATH = /\/home\/[^/\s]+/g;
const STEAM_ID_PATTERN = /(?<!\d)7656119\d{10}(?!\d)/g;
const GUID_PATTERN = /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi;
// Bohemia UID: 43 base64url characters and one `=`.
const BOHEMIA_UID_PATTERN = /(?<![\w+/-])[A-Za-z0-9+/_-]{43}=/g;
// A quoted player name: after the word `player`, or before `connected`, `disconnected` or `(id=`.
const PLAYER_NAME_PATTERN =
  /(\bplayer\s+)"[^"\r\n]*"|"[^"\r\n]*"(?=\s+(?:connected|disconnected|\(id=))/gi;

/** Scrubs IPs, credentials, webhooks, and user home directories before sharing externally. */
export function redactIncidentLine(line: string): string {
  return line
    .replace(PLAYER_NAME_PATTERN, (_match, prefix: string | undefined) => `${prefix ?? ''}[player]`)
    .replace(STEAM_ID_PATTERN, '[steam-id]')
    .replace(GUID_PATTERN, '[guid]')
    .replace(BOHEMIA_UID_PATTERN, '[uid]')
    .replace(DISCORD_WEBHOOK_PATTERN, '[REDACTED_WEBHOOK]')
    .replace(SECRET_KV_PATTERN, '$1$2[REDACTED]')
    .replace(IPV6_PATTERN, '[REDACTED_IP]')
    .replace(IPV4_PATTERN, '[REDACTED_IP]')
    .replace(WINDOWS_USER_PATH, '[REDACTED_HOME]')
    .replace(POSIX_HOME_PATH, '[REDACTED_HOME]');
}

function sanitizeSlug(name: string): string {
  const tokens = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const slug = tokens.join('-').slice(0, 40);
  return slug.length > 0 ? slug : 'server';
}

function formatFileTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

export interface IncidentSnapshotResult {
  fileName: string;
  body: string;
}

/**
 * Builds a redacted plain-text incident snapshot combining recent tails of RPT, Script, and Crash
 * logs alongside non-sensitive server metadata (Tier 2).
 */
export async function buildIncidentSnapshot(params: {
  server: Server;
  profilesDir: string | null;
  now?: Date;
}): Promise<IncidentSnapshotResult> {
  const { server, profilesDir, now = new Date() } = params;
  const sections: string[] = [
    '=== DayZ Server Manager — Redacted Incident Snapshot ===',
    `Exported At : ${now.toISOString()}`,
    `Server      : ${server.name}`,
    `Status      : ${server.status}`,
    `Ports       : game=${server.gamePort}, query=${server.queryPort}, rcon=${server.rconPort}`,
    'Redaction   : IPv4/IPv6 addresses, player names and ids, passwords/tokens, Discord webhooks, and home paths scrubbed.',
    '',
  ];

  for (const kind of INCIDENT_KINDS) {
    const { pattern } = LOG_KIND_CONFIG[kind];
    const file = profilesDir ? await findNewestLogFile(profilesDir, pattern) : null;
    sections.push(`================ ${kind.toUpperCase()} LOG ================`);
    if (!file) {
      sections.push('(no log file found)', '');
      continue;
    }

    const tail = await readLogTail(file.path, file.size, {
      maxLines: INCIDENT_MAX_LINES,
      maxBytes: INCIDENT_MAX_BYTES,
    });
    sections.push(
      `File        : ${file.name} (${file.size} bytes, modified ${file.modifiedAt.toISOString()})`,
      `Lines       : ${tail.firstLineNumber}–${tail.totalLines}${tail.truncated ? ' (tail)' : ''}`,
      '----------------------------------------------',
      ...tail.lines.map(redactIncidentLine),
      '',
    );
  }

  return {
    fileName: `incident-${sanitizeSlug(server.name)}-${formatFileTimestamp(now)}.txt`,
    body: `${sections.join('\n')}\n`,
  };
}
