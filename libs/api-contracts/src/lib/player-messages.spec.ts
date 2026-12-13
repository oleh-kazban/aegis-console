import { describe, expect, it } from 'vitest';

import {
  cancelledWarning,
  DEFAULT_PLAYER_WARNING_MINUTES,
  defaultRestartWarning,
  defaultStopWarning,
  playerWarningMinutesSchema,
} from './player-messages';
import { updateServerSchema } from './server.contract';

const EN_STOP = (minutes: string) =>
  `The server is going to be stopped in ${minutes}. Please stop and get out of your vehicle.`;
const EN_RESTART = (minutes: string) =>
  `The server is going to be restarted in ${minutes}. Please stop and get out of your vehicle.`;
const UK_STOP = (minutes: string) =>
  `Сервер буде зупинено через ${minutes}. Зупиніться та вийдіть із транспортного засобу.`;
const UK_RESTART = (minutes: string) =>
  `Сервер буде перезапущено через ${minutes}. Зупиніться та вийдіть із транспортного засобу.`;

describe('player warnings (DSM-00364)', () => {
  it.each([
    [61, '2 minutes'],
    [120, '2 minutes'],
    [121, '3 minutes'],
    [3600, '60 minutes'],
  ])('rounds %i seconds up to %s, in English by default', (delaySec, minutes) => {
    expect(defaultStopWarning(delaySec)).toBe(EN_STOP(minutes));
    expect(defaultRestartWarning(delaySec)).toBe(EN_RESTART(minutes));
  });

  it.each([1, 60])('gives only the final text with %i seconds left', delaySec => {
    expect(defaultStopWarning(delaySec, 'en-US')).toBe(
      'The server is stopping. Log out immediately.',
    );
    expect(defaultRestartWarning(delaySec, 'en-US')).toBe(
      'The server is restarting. Log out immediately.',
    );
    expect(defaultStopWarning(delaySec, 'uk-UA')).toBe(
      'Сервер зупиняється. Негайно вийдіть із гри.',
    );
    expect(defaultRestartWarning(delaySec, 'uk-UA')).toBe(
      'Сервер перезапускається. Негайно вийдіть із гри.',
    );
  });

  it.each([
    [2, '2 хвилини'],
    [4, '4 хвилини'],
    [5, '5 хвилин'],
    [11, '11 хвилин'],
    [12, '12 хвилин'],
    [20, '20 хвилин'],
    [21, '21 хвилину'],
    [22, '22 хвилини'],
    [30, '30 хвилин'],
  ])('uses the Ukrainian plural form for %i minutes', (count, minutes) => {
    expect(defaultStopWarning(count * 60, 'uk-UA')).toBe(UK_STOP(minutes));
    expect(defaultRestartWarning(count * 60, 'uk-UA')).toBe(UK_RESTART(minutes));
  });

  it.each([
    [false, 'en-US', 'The server shutdown has been cancelled.'],
    [true, 'en-US', 'The server restart has been cancelled.'],
    [false, 'uk-UA', 'Зупинку сервера скасовано.'],
    [true, 'uk-UA', 'Перезапуск сервера скасовано.'],
  ] as const)('has a localized cancel notice (restart %s, %s)', (restart, language, text) => {
    expect(cancelledWarning(restart, language)).toBe(text);
  });

  it('accepts only a supported player message language in a server update', () => {
    expect(updateServerSchema.parse({ playerMessageLanguage: 'uk-UA' })).toEqual({
      playerMessageLanguage: 'uk-UA',
    });
    expect(updateServerSchema.safeParse({ playerMessageLanguage: 'de-DE' }).success).toBe(false);
    expect(updateServerSchema.safeParse({ playerMessageLanguage: null }).success).toBe(false);
  });
});

describe('player warning times (DSM-00367)', () => {
  it('defaults to 30, 20, 15, 10, 5, 4, 3 and 2 minutes', () => {
    expect(DEFAULT_PLAYER_WARNING_MINUTES).toEqual([30, 20, 15, 10, 5, 4, 3, 2]);
  });

  it.each([
    ['an empty list', [], []],
    ['both bounds', [2, 60], [60, 2]],
    ['an unsorted list', [5, 30, 2, 10], [30, 10, 5, 2]],
  ])('accepts %s and returns it largest first', (_case, minutes, stored) => {
    expect(playerWarningMinutesSchema.parse(minutes)).toEqual(stored);
  });

  it.each([
    ['the always-sent 1 minute', [1]],
    ['zero', [0]],
    ['a negative number', [-5]],
    ['more than 60', [61]],
    ['a fraction', [2.5]],
    ['a duplicate', [5, 10, 5]],
    ['a numeric string', ['5']],
    ['null', null],
  ])('rejects %s in a server update', (_case, minutes) => {
    expect(updateServerSchema.safeParse({ playerWarningMinutes: minutes }).success).toBe(false);
  });

  it('reports a bad value on the list field, not on one of its items', () => {
    const result = updateServerSchema.safeParse({ playerWarningMinutes: [10, 61] });

    expect(result.error?.issues.map(issue => issue.path)).toEqual([['playerWarningMinutes']]);
  });

  it('leaves the list out of an update that does not send it', () => {
    expect(updateServerSchema.parse({ description: 'x' })).toEqual({ description: 'x' });
  });
});
