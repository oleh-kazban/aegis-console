/**
 * Lossless DayZ `whitelist.txt` parser and editor (DSM-00204).
 * Preserves standalone comments, inline `// nickname` notes, and existing formatting.
 */

const STEAM64_REGEX = /^\d{17}$/;
const BOHEMIA_UID_REGEX = /^[A-Za-z0-9+/_-]{43}=$/;
const SINGLE_LINE_CONTROL_REGEX = /[\r\n\0]/;

export type WhitelistIdType = 'steam64' | 'bohemia';

export interface WhitelistEntry {
  id: string;
  idType: WhitelistIdType;
  comment: string;
}

export interface WhitelistEntryInput {
  id: string;
  comment?: string;
}

export function classifyWhitelistId(raw: string): { id: string; idType: WhitelistIdType } | null {
  const trimmed = raw.trim();
  if (STEAM64_REGEX.test(trimmed)) {
    return { id: trimmed, idType: 'steam64' };
  }
  if (BOHEMIA_UID_REGEX.test(trimmed)) {
    return { id: trimmed, idType: 'bohemia' };
  }
  return null;
}

function sanitizeComment(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (SINGLE_LINE_CONTROL_REGEX.test(trimmed)) {
    throw new Error('Whitelist comment must be a single line without control characters.');
  }
  return trimmed;
}

function formatWhitelistLine(id: string, comment: string): string {
  return comment ? `${id}\t// ${comment}` : id;
}

// The ID is read first, so `//` inside a Bohemia UID never starts a comment (CR-13).
const LINE_ID = /^[ \t]*(\d{17}|[A-Za-z0-9+/_-]{43}=)/;
const LEADING_BOM = /^(?:\uFEFF|\xEF\xBB\xBF)/;

/** Lines keep their terminators, so joining them back changes no byte. */
function splitLines(content: string): string[] {
  return content.split(/(?<=\n)/);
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

function parseWhitelistLine(rawLine: string): WhitelistEntry | null {
  const line = rawLine.replace(LEADING_BOM, '');
  const match = LINE_ID.exec(line);
  const classified = match && classifyWhitelistId(match[1]);
  if (!match || !classified) {
    return null;
  }
  const rest = trimBlank(line.slice(match[0].length));
  if (rest && !rest.startsWith('//')) {
    return null;
  }
  return { ...classified, comment: trimBlank(rest.slice(2)) };
}

/** Extracts all valid, deduplicated entries from a `whitelist.txt` file. */
export function parseWhitelistFile(content: string): WhitelistEntry[] {
  const entries: WhitelistEntry[] = [];
  const seen = new Set<string>();

  for (const rawLine of splitLines(content)) {
    const entry = parseWhitelistLine(rawLine);
    if (!entry || seen.has(entry.id)) {
      continue;
    }
    seen.add(entry.id);
    entries.push(entry);
  }

  return entries;
}

/**
 * Parses multiline bulk-paste text (`76561198... // Alice`, one per line) into valid entries
 * and reports any non-blank, non-comment lines that could not be recognized.
 */
export function parseWhitelistBulkText(text: string): {
  entries: WhitelistEntry[];
  invalidLines: string[];
} {
  const entries: WhitelistEntry[] = [];
  const invalidLines: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('//')) {
      continue;
    }
    const parsed = parseWhitelistLine(trimmed);
    if (!parsed) {
      invalidLines.push(trimmed);
      continue;
    }
    if (!seen.has(parsed.id)) {
      seen.add(parsed.id);
      entries.push(parsed);
    }
  }

  return { entries, invalidLines };
}

/**
 * Plans an append to `whitelist.txt`: `base` is the existing content (terminated if needed) and
 * `append` the new lines, both in the file's line ending. Listed IDs are skipped.
 */
export function addWhitelistEntries(
  existingContent: string,
  additions: readonly WhitelistEntryInput[],
): { base: string; append: string; added: WhitelistEntry[]; skipped: string[] } {
  const existingIds = new Set(parseWhitelistFile(existingContent).map(entry => entry.id));
  const added: WhitelistEntry[] = [];
  const skipped: string[] = [];
  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  let append = '';

  for (const item of additions) {
    const classified = classifyWhitelistId(item.id);
    if (!classified) {
      throw new Error(`Invalid whitelist player ID: '${item.id}'.`);
    }
    if (existingIds.has(classified.id)) {
      skipped.push(classified.id);
      continue;
    }
    const comment = sanitizeComment(item.comment);
    existingIds.add(classified.id);
    added.push({ id: classified.id, idType: classified.idType, comment });
    append += `${formatWhitelistLine(classified.id, comment)}${eol}`;
  }

  const base =
    append && existingContent && !existingContent.endsWith('\n')
      ? `${existingContent}${eol}`
      : existingContent;
  return { base, append, added, skipped };
}

/** Removes every line of `targetId`; all other lines stay as they are. */
export function removeWhitelistEntry(
  existingContent: string,
  targetId: string,
): { content: string; removed: boolean } {
  const classified = classifyWhitelistId(targetId);
  if (!classified) {
    return { content: existingContent, removed: false };
  }
  const lines = splitLines(existingContent);
  const kept = lines.filter(line => parseWhitelistLine(line)?.id !== classified.id);
  return { content: kept.join(''), removed: kept.length < lines.length };
}
