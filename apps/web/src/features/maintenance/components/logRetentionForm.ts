import type { TFunction } from 'i18next';

import {
  LOG_ARCHIVE_RETENTION_MAX_DAYS,
  LOG_ARCHIVE_RETENTION_MIN_DAYS,
  LOG_HOT_RETENTION_MAX_DAYS,
  LOG_HOT_RETENTION_MIN_DAYS,
  LOG_MAX_ARCHIVE_MAX_BYTES,
  LOG_MAX_ARCHIVE_MIN_BYTES,
  LOG_MAX_CRASH_DUMPS_MAX,
  LOG_MAX_CRASH_DUMPS_MIN,
  type LogRetentionPolicyDto,
  type UpdateLogRetentionPolicyDto,
  updateLogRetentionPolicySchema,
} from '@aegis/api-contracts';

const BYTES_PER_MIB = 1024 * 1024;

export const MIN_ARCHIVE_MIB = Math.round(LOG_MAX_ARCHIVE_MIN_BYTES / BYTES_PER_MIB);
export const MAX_ARCHIVE_MIB = Math.round(LOG_MAX_ARCHIVE_MAX_BYTES / BYTES_PER_MIB);

export interface LogRetentionFormValues extends Record<string, unknown> {
  enabled: boolean;
  hotRetentionDays: string;
  archiveEnabled: boolean;
  archiveRetentionDays: string;
  maxArchiveMb: string;
  maxCrashDumps: string;
  runOnStop: boolean;
  dailySweepEnabled: boolean;
}

export function toFormValues(policy: LogRetentionPolicyDto): LogRetentionFormValues {
  return {
    enabled: policy.enabled,
    hotRetentionDays: String(policy.hotRetentionDays),
    archiveEnabled: policy.archiveEnabled,
    archiveRetentionDays:
      policy.archiveRetentionDays === null ? '' : String(policy.archiveRetentionDays),
    maxArchiveMb:
      policy.maxArchiveBytes === null
        ? ''
        : String(Math.round(policy.maxArchiveBytes / BYTES_PER_MIB)),
    maxCrashDumps: String(policy.maxCrashDumps),
    runOnStop: policy.runOnStop,
    dailySweepEnabled: policy.dailySweepEnabled,
  };
}

/** A whole number, `null` when blank, or the raw text so an invalid entry still counts as a change. */
function parseField(raw: string): number | string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  return /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : raw;
}

export function toComparablePayload(values: LogRetentionFormValues) {
  const maxMb = parseField(values.maxArchiveMb);
  return {
    enabled: values.enabled,
    hotRetentionDays: parseField(values.hotRetentionDays),
    archiveEnabled: values.archiveEnabled,
    archiveRetentionDays: parseField(values.archiveRetentionDays),
    maxArchiveBytes: typeof maxMb === 'number' ? maxMb * BYTES_PER_MIB : maxMb,
    maxCrashDumps: parseField(values.maxCrashDumps),
    runOnStop: values.runOnStop,
    dailySweepEnabled: values.dailySweepEnabled,
  };
}

/** Request body of values that passed `validateRetention`. */
export function toRetentionPayload(values: LogRetentionFormValues): UpdateLogRetentionPolicyDto {
  return updateLogRetentionPolicySchema.parse(toComparablePayload(values));
}

function isWithin(raw: string, min: number, max: number, optional = false): boolean {
  const value = parseField(raw);
  if (value === null) {
    return optional;
  }
  return typeof value === 'number' && value >= min && value <= max;
}

export function validateRetention(
  values: LogRetentionFormValues,
  t: TFunction,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const hot = { min: LOG_HOT_RETENTION_MIN_DAYS, max: LOG_HOT_RETENTION_MAX_DAYS };
  if (!isWithin(values.hotRetentionDays, hot.min, hot.max)) {
    errors.hotRetentionDays = t('maintenance.logRetention.validation.hotDays', hot);
  }
  const days = { min: LOG_ARCHIVE_RETENTION_MIN_DAYS, max: LOG_ARCHIVE_RETENTION_MAX_DAYS };
  if (!isWithin(values.archiveRetentionDays, days.min, days.max, true)) {
    errors.archiveRetentionDays = t('maintenance.logRetention.validation.archiveDays', days);
  }
  const size = { min: MIN_ARCHIVE_MIB, max: MAX_ARCHIVE_MIB };
  if (!isWithin(values.maxArchiveMb, size.min, size.max, true)) {
    errors.maxArchiveMb = t('maintenance.logRetention.validation.maxArchiveMb', size);
  }
  const dumps = { min: LOG_MAX_CRASH_DUMPS_MIN, max: LOG_MAX_CRASH_DUMPS_MAX };
  if (!isWithin(values.maxCrashDumps, dumps.min, dumps.max)) {
    errors.maxCrashDumps = t('maintenance.logRetention.validation.maxDumps', dumps);
  }
  return errors;
}
