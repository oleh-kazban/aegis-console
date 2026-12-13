import { i18n } from '@aegis/web/core/i18n';

const DIGITS = /^\d+$/;

/** `05` and `5` are the same minute, so the duplicate check has to see one spelling. */
export function toWarningTag(raw: string): string {
  const tag = raw.trim();
  return DIGITS.test(tag) ? String(Number(tag)) : tag;
}

/** The inline message for a typed warning time, or true when it can be added. */
export function warningTagError(tag: string, range: { min: number; max: number }): string | true {
  if (!DIGITS.test(tag)) {
    return i18n.t('maintenance.playerWarnings.validation.notNumber');
  }
  const minutes = Number(tag);
  return minutes >= range.min && minutes <= range.max
    ? true
    : i18n.t('maintenance.playerWarnings.validation.range', range);
}
