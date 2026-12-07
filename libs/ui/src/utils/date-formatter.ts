/**
 * Utility functions for date-only (YYYY-MM-DD) manipulation without timezone drift.
 */

export function toDateOnlyString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateOnly(dateString: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) {
    throw new RangeError(`Invalid date-only value: ${dateString}`);
  }

  const [, yearString, monthString, dayString] = match;
  const year = Number(yearString);
  const month = Number(monthString);
  const day = Number(dayString);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);

  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new RangeError(`Invalid date-only value: ${dateString}`);
  }

  return date;
}

/** The page language (`<html lang>`), so kit formatting follows the app language; else the runtime default. */
export function documentLocale(): string | undefined {
  return typeof document === 'undefined' ? undefined : document.documentElement.lang || undefined;
}

export function formatDateOnly(
  dateOrString: string | Date,
  locale = documentLocale(),
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = typeof dateOrString === 'string' ? parseDateOnly(dateOrString) : dateOrString;
  const defaultOptions: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  };

  return new Intl.DateTimeFormat(locale, options ?? defaultOptions).format(date);
}

/**
 * Formats a Date or date string into relative time in the page language (`Intl.RelativeTimeFormat`).
 *
 * @param timestamp - ISO string or Date instance.
 * @returns Relative time ("now", "5m ago" in English); a date after 7 days; the input when it is not a date.
 */
export function formatTimestamp(timestamp: string | Date): string {
  try {
    const date = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
    if (Number.isNaN(date.getTime())) {
      return String(timestamp);
    }

    const locale = documentLocale();
    // 'auto' only for "now": it would turn -1 day into "yesterday", a calendar day, not 24 hours.
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'narrow' });
    const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSec < 60) {
      return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' }).format(
        0,
        'second',
      );
    }
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return rtf.format(-diffMin, 'minute');
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return rtf.format(-diffHours, 'hour');
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return rtf.format(-diffDays, 'day');
    return date.toLocaleDateString(locale);
  } catch {
    return String(timestamp);
  }
}
