/**
 * BattlEye `bans.txt` codec and RCON moderation command formatters (DSM-00197, DSM-00198, DSM-00199).
 */

const GUID_REGEX = /^[0-9a-fA-F]{32}$/;
const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const PRINTABLE_ASCII_REGEX = /^[\x20-\x7e]*$/;

export type BattlEyeBanTargetType = 'guid' | 'ip';

export interface BattlEyeBanEntry {
  /** Normalized BattlEye GUID (lowercase 32-hex) or IPv4 address. */
  target: string;
  targetType: BattlEyeBanTargetType;
  /** Unix timestamp in seconds when the ban expires, or `null` for permanent (`-1`). */
  expiresAtSec: number | null;
  reason: string;
}

export function classifyBanTarget(
  raw: string,
): { target: string; targetType: BattlEyeBanTargetType } | null {
  const trimmed = raw.trim();
  if (GUID_REGEX.test(trimmed)) {
    return { target: trimmed.toLowerCase(), targetType: 'guid' };
  }
  if (IPV4_REGEX.test(trimmed)) {
    return { target: trimmed, targetType: 'ip' };
  }
  return null;
}

// Not `String.trim` or `\s`: in latin1 text, byte A0 (part of many UTF-8 letters) is whitespace.
const BLANK = ' \t\r\n';

function trimBlank(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && BLANK.includes(value[start])) start += 1;
  while (end > start && BLANK.includes(value[end - 1])) end -= 1;
  return value.slice(start, end);
}
const LEADING_BOM = /^(?:\uFEFF|\xEF\xBB\xBF)/;
const BAN_HEAD = /^([^ \t]+)[ \t]+(-?\d+)(?![^ \t])/;

/** Lines keep their terminators, so joining them back changes no byte. */
function splitLines(content: string): string[] {
  return content.split(/(?<=\n)/);
}

function parseBanLine(rawLine: string): BattlEyeBanEntry | null {
  const line = trimBlank(rawLine.replace(LEADING_BOM, ''));
  const match = BAN_HEAD.exec(line);
  const classified = match && classifyBanTarget(match[1]);
  if (!match || !classified) {
    return null;
  }
  const rawExpiry = Number(match[2]);
  if (!Number.isSafeInteger(rawExpiry)) {
    return null;
  }
  return {
    target: classified.target,
    targetType: classified.targetType,
    expiresAtSec: rawExpiry <= 0 ? null : rawExpiry,
    reason: trimBlank(line.slice(match[0].length)),
  };
}

/**
 * Every valid line of a BattlEye `bans.txt`, duplicates and expired ones included. Comment, blank
 * and malformed lines are skipped.
 */
export function parseBansFile(content: string): BattlEyeBanEntry[] {
  return splitLines(content)
    .map(parseBanLine)
    .filter((entry): entry is BattlEyeBanEntry => entry !== null);
}

/**
 * Prepares `content` for appending a ban on `target`: expired lines for it are dropped, every
 * other line stays as it is. `null` when an active ban for the target exists.
 */
export function planBanAdd(
  content: string,
  target: string,
  nowSec: number,
): { base: string; eol: '\n' | '\r\n' } | null {
  const kept: string[] = [];
  for (const line of splitLines(content)) {
    const entry = parseBanLine(line);
    if (entry?.target !== target) {
      kept.push(line);
    } else if (entry.expiresAtSec === null || entry.expiresAtSec > nowSec) {
      return null;
    }
  }
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const base = kept.join('');
  return { base: base && !base.endsWith('\n') ? `${base}${eol}` : base, eol };
}

/** One `bans.txt` line (`<target> <-1|unixSec> [reason]`), without a terminator. */
export function formatBanLine(entry: BattlEyeBanEntry): string {
  const expiry = entry.expiresAtSec === null ? '-1' : String(entry.expiresAtSec);
  const reason = sanitizeSingleLineAscii(entry.reason);
  return reason ? `${entry.target} ${expiry} ${reason}` : `${entry.target} ${expiry}`;
}

/** Removes every line of `target`; all other lines stay as they are. */
export function removeBanLines(
  content: string,
  target: string,
): { content: string; removed: boolean } {
  const lines = splitLines(content);
  const kept = lines.filter(line => parseBanLine(line)?.target !== target);
  return { content: kept.join(''), removed: kept.length < lines.length };
}

function sanitizeSingleLineAscii(value: string): string {
  const trimmed = value.trim();
  if (!PRINTABLE_ASCII_REGEX.test(trimmed)) {
    throw new Error('RCON moderation reason must contain printable single-line ASCII characters.');
  }
  return trimmed;
}

function assertNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
}

/** Formats a BattlEye RCON `kick <slot> [reason]` command. */
export function formatKickCommand(slot: number, reason = ''): string {
  assertNonNegativeInt(slot, 'Player slot');
  const cleanReason = sanitizeSingleLineAscii(reason);
  return cleanReason ? `kick ${slot} ${cleanReason}` : `kick ${slot}`;
}

/** Formats a BattlEye RCON `ban <slot> <minutes> [reason]` command (`0` = permanent). */
export function formatBanCommand(slot: number, durationMinutes: number, reason = ''): string {
  assertNonNegativeInt(slot, 'Player slot');
  assertNonNegativeInt(durationMinutes, 'Ban duration');
  const cleanReason = sanitizeSingleLineAscii(reason);
  return cleanReason
    ? `ban ${slot} ${durationMinutes} ${cleanReason}`
    : `ban ${slot} ${durationMinutes}`;
}
