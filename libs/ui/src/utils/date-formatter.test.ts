import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatDateOnly, formatTimestamp, parseDateOnly, toDateOnlyString } from './date-formatter';

describe('date-formatter utilities', () => {
  it('formats Date to YYYY-MM-DD string', () => {
    const date = new Date(2025, 4, 15); // May 15, 2025
    expect(toDateOnlyString(date)).toBe('2025-05-15');
  });

  it('parses valid date-only string to midnight Date', () => {
    const parsed = parseDateOnly('2025-10-25');
    expect(parsed.getFullYear()).toBe(2025);
    expect(parsed.getMonth()).toBe(9); // 0-indexed October
    expect(parsed.getDate()).toBe(25);
    expect(parsed.getHours()).toBe(0);
  });

  it('throws RangeError on malformed or non-existent date strings', () => {
    expect(() => parseDateOnly('not-a-date')).toThrow(RangeError);
    expect(() => parseDateOnly('2025-02-31')).toThrow(RangeError); // February 31
    expect(() => parseDateOnly('2025-13-01')).toThrow(RangeError); // Month 13
  });

  it('formats date-only string and Date object using locale options', () => {
    const formatted = formatDateOnly('2025-05-15', 'en-US');
    expect(formatted).toContain('May');
    expect(formatted).toContain('15');
    expect(formatted).toContain('2025');

    const formattedDateObj = formatDateOnly(new Date(2025, 4, 15), 'en-US');
    expect(formattedDateObj).toContain('May');
  });

  describe('formatTimestamp', () => {
    it('returns string unchanged when passed a formatted string', () => {
      expect(formatTimestamp('5m ago')).toBe('5m ago');
      expect(formatTimestamp('Yesterday at 4:00 PM')).toBe('Yesterday at 4:00 PM');
    });

    // R-LNG-7, CR-2: relative time follows the document language; units count elapsed time
    // (numeric 'always'), only "now" uses the idiomatic form (numeric 'auto').
    describe('relative time', () => {
      beforeEach(() => {
        vi.setSystemTime(new Date('2026-10-27T12:00:00Z'));
      });

      afterEach(() => {
        document.documentElement.lang = '';
        vi.useRealTimers();
      });

      describe('in en-US', () => {
        beforeEach(() => {
          document.documentElement.lang = 'en-US';
        });

        it('says now for less than 60 seconds ago and for a future time', () => {
          expect(formatTimestamp(new Date('2026-10-27T11:59:30Z'))).toBe('now');
          expect(formatTimestamp(new Date('2026-10-27T11:59:01Z'))).toBe('now');
          expect(formatTimestamp('2026-10-27T12:00:10Z')).toBe('now');
        });

        it('counts minutes from 60 seconds up to 59 minutes', () => {
          expect(formatTimestamp(new Date('2026-10-27T11:59:00Z'))).toBe('1m ago');
          expect(formatTimestamp('2026-10-27T11:55:00Z')).toBe('5m ago');
          expect(formatTimestamp(new Date('2026-10-27T11:01:00Z'))).toBe('59m ago');
        });

        it('counts hours from 60 minutes up to 23 hours', () => {
          expect(formatTimestamp(new Date('2026-10-27T11:00:00Z'))).toBe('1h ago');
          expect(formatTimestamp('2026-10-27T10:00:00Z')).toBe('2h ago');
          expect(formatTimestamp(new Date('2026-10-26T13:00:00Z'))).toBe('23h ago');
        });

        it('counts days from 24 hours up to 6 days, never "yesterday"', () => {
          expect(formatTimestamp(new Date('2026-10-26T12:00:00Z'))).toBe('1d ago');
          expect(formatTimestamp(new Date('2026-10-21T12:00:00Z'))).toBe('6d ago');
        });

        it('shows the date for 7 days or more', () => {
          const sevenDaysAgo = new Date('2026-10-20T12:00:00Z');

          expect(formatTimestamp(sevenDaysAgo)).toBe(sevenDaysAgo.toLocaleDateString('en-US'));
        });
      });

      describe('in uk-UA', () => {
        const now = new Intl.RelativeTimeFormat('uk-UA', { numeric: 'auto', style: 'narrow' });
        const units = new Intl.RelativeTimeFormat('uk-UA', {
          numeric: 'always',
          style: 'narrow',
        });

        beforeEach(() => {
          document.documentElement.lang = 'uk-UA';
        });

        it('says now for less than 60 seconds ago and for a future time', () => {
          expect(formatTimestamp(new Date('2026-10-27T11:59:30Z'))).toBe(now.format(0, 'second'));
          expect(formatTimestamp('2026-10-27T12:00:10Z')).toBe(now.format(0, 'second'));
        });

        it('counts minutes, hours and days in Ukrainian', () => {
          expect(formatTimestamp(new Date('2026-10-27T11:59:00Z'))).toBe(
            units.format(-1, 'minute'),
          );
          expect(formatTimestamp(new Date('2026-10-27T11:01:00Z'))).toBe(
            units.format(-59, 'minute'),
          );
          expect(formatTimestamp(new Date('2026-10-27T11:00:00Z'))).toBe(units.format(-1, 'hour'));
          expect(formatTimestamp(new Date('2026-10-26T13:00:00Z'))).toBe(units.format(-23, 'hour'));
          expect(formatTimestamp(new Date('2026-10-24T12:00:00Z'))).toBe(units.format(-3, 'day'));
          expect(formatTimestamp(new Date('2026-10-21T12:00:00Z'))).toBe(units.format(-6, 'day'));
        });

        it('says one day ago with the number, not «учора»', () => {
          const oneDayAgo = formatTimestamp(new Date('2026-10-26T12:00:00Z'));

          expect(oneDayAgo).toContain('1');
          expect(oneDayAgo).not.toMatch(/учора|вчора/);
        });

        it('shows the date in Ukrainian for 7 days or more', () => {
          const tenDaysAgo = new Date('2026-10-17T12:00:00Z');

          expect(formatTimestamp(tenDaysAgo)).toBe(tenDaysAgo.toLocaleDateString('uk-UA'));
        });
      });
    });

    it('formats dates 7 days or older using toLocaleDateString()', () => {
      const now = new Date('2026-10-27T12:00:00Z');
      vi.setSystemTime(now);

      const tenDaysAgo = new Date('2026-10-17T12:00:00Z');
      expect(formatTimestamp(tenDaysAgo)).toBe(tenDaysAgo.toLocaleDateString());

      vi.useRealTimers();
    });

    it('handles invalid date objects gracefully via catch block', () => {
      const invalidDate = {
        getTime() {
          throw new Error('Explosion');
        },
        toString() {
          return '[Invalid Custom Date]';
        },
      } as unknown as Date;

      expect(formatTimestamp(invalidDate)).toBe('[Invalid Custom Date]');
    });
  });

  // CR-1, R-LNG-7 (docs-internal/product/translations.md): kit defaults follow the document language.
  describe('defaults that follow the document language', () => {
    afterEach(() => {
      document.documentElement.lang = '';
      vi.useRealTimers();
    });

    it('formats a date older than 7 days in the document language', () => {
      vi.setSystemTime(new Date('2026-10-27T12:00:00Z'));
      document.documentElement.lang = 'uk-UA';
      const tenDaysAgo = new Date('2026-10-17T12:00:00Z');

      expect(formatTimestamp(tenDaysAgo)).toBe(tenDaysAgo.toLocaleDateString('uk-UA'));
    });

    it('formats a date-only value in the document language when no locale is passed', () => {
      document.documentElement.lang = 'uk-UA';
      const expected = new Intl.DateTimeFormat('uk-UA', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(new Date(2025, 4, 15));

      expect(formatDateOnly('2025-05-15')).toBe(expected);
    });

    it('still uses an explicit locale over the document language', () => {
      document.documentElement.lang = 'uk-UA';

      expect(formatDateOnly('2025-05-15', 'en-US')).toContain('May');
    });
  });
});
