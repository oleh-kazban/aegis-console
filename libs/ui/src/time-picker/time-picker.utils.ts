import type { TimePickerMinuteStep } from './TimePicker.types';

export interface ParsedTime {
  hours: number;
  minutes: number;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Parses a strict 24-hour 'HH:MM' string into numeric hours and minutes. */
export function parseTime(value: string | undefined): ParsedTime | null {
  if (!value) {
    return null;
  }
  const match = TIME_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  return {
    hours: Number(match[1]),
    minutes: Number(match[2]),
  };
}

/** Formats numeric hours and minutes into a zero-padded 24-hour 'HH:MM' string. */
export function formatTime(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Converts a parsed time to minutes since midnight for range comparisons. */
export function toTotalMinutes(time: ParsedTime): number {
  return time.hours * 60 + time.minutes;
}

/** Returns true when `candidate` falls within the inclusive `[minTime, maxTime]` bounds. */
export function isTimeWithinRange(
  hours: number,
  minutes: number,
  minTime: ParsedTime | null,
  maxTime: ParsedTime | null,
): boolean {
  const total = hours * 60 + minutes;
  if (minTime !== null && total < toTotalMinutes(minTime)) {
    return false;
  }
  if (maxTime !== null && total > toTotalMinutes(maxTime)) {
    return false;
  }
  return true;
}

/** Returns true when at least one minute option in `hours` is selectable within bounds. */
export function isHourSelectable(
  hours: number,
  minuteOptions: readonly number[],
  minTime: ParsedTime | null,
  maxTime: ParsedTime | null,
): boolean {
  return minuteOptions.some(minutes => isTimeWithinRange(hours, minutes, minTime, maxTime));
}

export const HOURS_24: readonly number[] = Array.from({ length: 24 }, (_, index) => index);

/** Builds the list of selectable minutes in `[0, 59]` for the requested step. */
export function buildMinuteOptions(step: TimePickerMinuteStep): number[] {
  const result: number[] = [];
  for (let minute = 0; minute < 60; minute += step) {
    result.push(minute);
  }
  return result;
}
