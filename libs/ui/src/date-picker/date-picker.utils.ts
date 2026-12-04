import type { DayPickerLocale } from 'react-day-picker';
import { de, enUS, uk } from 'react-day-picker/locale';

const LOCALES: Record<string, DayPickerLocale> = { en: enUS, de, uk };

export function resolveDayPickerLocale(locale?: string): DayPickerLocale {
  const language = locale?.split('-')[0]?.toLowerCase() ?? 'en';
  return LOCALES[language] ?? enUS;
}
