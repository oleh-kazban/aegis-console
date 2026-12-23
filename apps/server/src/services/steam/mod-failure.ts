import {
  type BackgroundTaskItemDto,
  MAX_TASK_ITEM_REASON_LENGTH,
  type ModFailureReasonCode,
  type ModTaskStage,
} from '@aegis/api-contracts';

import { ModLinkError } from '../server/mod-link.service';

/** Fixed reason texts. None holds an absolute path or a secret (the path goes to `detail`, app.log only). */
export const REASON_TEXT = {
  REAL_FOLDER_EXISTS:
    'a real folder already exists in the server folder (back up and replace to fix)',
  CONTENT_MISSING: 'the downloaded Workshop content was not found',
  META_MISMATCH: 'the downloaded folder meta.cpp does not match the Workshop id',
  MOD_REMOVED: 'the mod was removed or disabled during the run',
  NO_RESULT: 'no result from SteamCMD',
} as const;

const FIXED_TEXT_CODES: ReadonlySet<string> = new Set(Object.keys(REASON_TEXT));
const MAX_LISTED_NAMES = 3;
const MAX_LISTED_GROUPS = 5;

export interface ModFailure {
  reasonCode: string;
  reason: string;
  /** Raw error or path for app.log only; never sent to the client. */
  detail?: string;
}

export function truncateReason(reason: string): string {
  return reason.length > MAX_TASK_ITEM_REASON_LENGTH
    ? `${reason.slice(0, MAX_TASK_ITEM_REASON_LENGTH - 1)}…`
    : reason;
}

/** Untrusted reason text: control characters become spaces (single line), then capped. */
export function sanitizeReason(reason: string): string {
  return truncateReason(reason.replace(/\p{Cc}+/gu, ' ').trim());
}

export class ModStepError extends Error {
  constructor(
    readonly stage: ModTaskStage,
    readonly reasonCode: ModFailureReasonCode,
    readonly reason: string,
    readonly detail: string,
  ) {
    super(reason);
    this.name = 'ModStepError';
  }
}

function errnoCode(err: unknown): string {
  return err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
    ? err.code
    : 'unknown';
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Turns an error from the link or key step into a step error whose reason is safe for the DTO. */
export function classifyFinalizeError(err: unknown, stage: ModTaskStage): ModStepError {
  if (err instanceof ModStepError) return err;
  if (err instanceof ModLinkError) {
    const reason =
      err.reasonCode === 'LINK_FAILED'
        ? 'Linking failed (invalid folder or install path)'
        : REASON_TEXT[err.reasonCode as keyof typeof REASON_TEXT];
    return new ModStepError(stage, err.reasonCode, reason, err.message);
  }
  if (stage === 'keys') {
    return new ModStepError(
      stage,
      'KEYS_FAILED',
      `Key sync failed (${errnoCode(err)})`,
      messageOf(err),
    );
  }
  return new ModStepError(
    stage,
    'LINK_FAILED',
    `Linking failed (${errnoCode(err)})`,
    messageOf(err),
  );
}

interface FailureGroup {
  reason: string;
  names: string[];
}

function groupFailures(items: readonly BackgroundTaskItemDto[]): FailureGroup[] {
  const groups = new Map<string, FailureGroup>();
  for (const item of items) {
    if (item.outcome !== 'failed') continue;
    const code = item.reasonCode ?? 'NO_RESULT';
    const reason =
      item.reason ?? (code in REASON_TEXT ? REASON_TEXT[code as keyof typeof REASON_TEXT] : code);
    const key = FIXED_TEXT_CODES.has(code) ? code : `${code}\u0000${reason}`;
    const group = groups.get(key);
    if (group) group.names.push(item.name);
    else groups.set(key, { reason, names: [item.name] });
  }
  // Array.prototype.sort is stable, so equal counts keep first-seen order.
  return [...groups.values()].sort((a, b) => b.names.length - a.names.length);
}

function formatGroup(group: FailureGroup): string {
  const count = group.names.length;
  const listed = group.names.slice(0, MAX_LISTED_NAMES).join(', ');
  const more = count > MAX_LISTED_NAMES ? ` and ${count - MAX_LISTED_NAMES} more` : '';
  return `${count} ${count === 1 ? 'mod' : 'mods'}: ${group.reason} — ${listed}${more}`;
}

/** One line per distinct reason, most mods first; at most five groups. */
export function formatFailureGroups(items: readonly BackgroundTaskItemDto[]): string {
  const groups = groupFailures(items);
  const lines = groups.slice(0, MAX_LISTED_GROUPS).map(formatGroup);
  if (groups.length > MAX_LISTED_GROUPS) {
    lines.push(`and ${groups.length - MAX_LISTED_GROUPS} more reasons`);
  }
  return lines.join('\n');
}

export function formatFailureSummary(params: {
  done: number;
  total: number;
  pastVerb: string;
  items: readonly BackgroundTaskItemDto[];
}): string {
  const failed = params.items.filter(i => i.outcome === 'failed').length;
  return [
    `${params.done}/${params.total} mods ${params.pastVerb}; ${failed} failed.`,
    formatFailureGroups(params.items),
  ].join('\n');
}
