/** How late a scheduled run may start; anything later is skipped, never replayed (DSM-00241). */
export const SCHEDULED_RUN_GRACE_MS = 30_000;

/**
 * Wall-clock timestamps of `timeOfDay` (`HH:MM`) in the host's local time zone, from yesterday to
 * two days ahead, ascending. The scheduler and `nextRunAt` share it, so DST behaves the same.
 */
export function occurrencesAround(now: number, timeOfDay: string): number[] {
  const [hour, minute] = timeOfDay.split(':').map(Number);
  const base = new Date(now);
  return [-1, 0, 1, 2].map(dayOffset =>
    new Date(
      base.getFullYear(),
      base.getMonth(),
      base.getDate() + dayOffset,
      hour,
      minute,
    ).getTime(),
  );
}
