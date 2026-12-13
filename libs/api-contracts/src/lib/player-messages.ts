import { z } from 'zod';

import type { AppLocale } from './profile.contract';

/** A delayed stop with this much time left, or less, has only the final warning to give. */
export const FINAL_WARNING_SEC = 60;

/** The 1-minute warning is always sent, so it is not part of the configurable list. */
export const PLAYER_WARNING_MINUTE_MIN = 2;
export const PLAYER_WARNING_MINUTE_MAX = 60;
/** Minutes before a delayed stop at which players are warned again, per server (DSM-00367). */
export const DEFAULT_PLAYER_WARNING_MINUTES: readonly number[] = [30, 20, 15, 10, 5, 4, 3, 2];

/** One check for the whole list, so an API field error lands on the field and not on an item. */
export const playerWarningMinutesSchema = z
  .array(z.number())
  .refine(
    minutes =>
      new Set(minutes).size === minutes.length &&
      minutes.every(
        value =>
          Number.isInteger(value) &&
          value >= PLAYER_WARNING_MINUTE_MIN &&
          value <= PLAYER_WARNING_MINUTE_MAX,
      ),
    `Warning times must be different whole numbers from ${PLAYER_WARNING_MINUTE_MIN} to ${PLAYER_WARNING_MINUTE_MAX}`,
  )
  .transform(minutes => [...minutes].sort((a, b) => b - a));

interface PlayerMessages {
  minutes: (count: number) => string;
  stop: (minutes: string) => string;
  restart: (minutes: string) => string;
  stopFinal: string;
  restartFinal: string;
  stopCancelled: string;
  restartCancelled: string;
}

const ukrainianPlurals = new Intl.PluralRules('uk-UA');
const UKRAINIAN_MINUTES: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: 'хвилину',
  few: 'хвилини',
};

const PLAYER_MESSAGES: Record<AppLocale, PlayerMessages> = {
  'en-US': {
    minutes: count => `${count} ${count === 1 ? 'minute' : 'minutes'}`,
    stop: minutes =>
      `The server is going to be stopped in ${minutes}. Please stop and get out of your vehicle.`,
    restart: minutes =>
      `The server is going to be restarted in ${minutes}. Please stop and get out of your vehicle.`,
    stopFinal: 'The server is stopping. Log out immediately.',
    restartFinal: 'The server is restarting. Log out immediately.',
    stopCancelled: 'The server shutdown has been cancelled.',
    restartCancelled: 'The server restart has been cancelled.',
  },
  'uk-UA': {
    minutes: count => `${count} ${UKRAINIAN_MINUTES[ukrainianPlurals.select(count)] ?? 'хвилин'}`,
    stop: minutes =>
      `Сервер буде зупинено через ${minutes}. Зупиніться та вийдіть із транспортного засобу.`,
    restart: minutes =>
      `Сервер буде перезапущено через ${minutes}. Зупиніться та вийдіть із транспортного засобу.`,
    stopFinal: 'Сервер зупиняється. Негайно вийдіть із гри.',
    restartFinal: 'Сервер перезапускається. Негайно вийдіть із гри.',
    stopCancelled: 'Зупинку сервера скасовано.',
    restartCancelled: 'Перезапуск сервера скасовано.',
  },
};

/** In-game warning for a stop that is `delaySec` away (DSM-00167). */
export function defaultStopWarning(delaySec: number, language: AppLocale = 'en-US'): string {
  const text = PLAYER_MESSAGES[language];
  return delaySec > FINAL_WARNING_SEC
    ? text.stop(text.minutes(Math.ceil(delaySec / 60)))
    : text.stopFinal;
}

/** In-game warning for a restart that is `delaySec` away (DSM-00168). */
export function defaultRestartWarning(delaySec: number, language: AppLocale = 'en-US'): string {
  const text = PLAYER_MESSAGES[language];
  return delaySec > FINAL_WARNING_SEC
    ? text.restart(text.minutes(Math.ceil(delaySec / 60)))
    : text.restartFinal;
}

/** Told to players when a pending stop or restart is cancelled. */
export function cancelledWarning(restart: boolean, language: AppLocale = 'en-US'): string {
  const text = PLAYER_MESSAGES[language];
  return restart ? text.restartCancelled : text.stopCancelled;
}
