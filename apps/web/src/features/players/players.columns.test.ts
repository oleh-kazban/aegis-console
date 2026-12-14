import { afterEach, describe, expect, it } from 'vitest';

import { i18n } from '@aegis/web/core/i18n';

import {
  DEFAULT_PLAYER_COLUMNS,
  PLAYER_COLUMNS_STORAGE_KEY,
  TRAILING_PLAYER_COLUMN_IDS,
} from './players.columns';

afterEach(async () => {
  await i18n.changeLanguage('en-US');
});

describe('player columns (AC-5, AC-6)', () => {
  it('has twelve columns, seven visible by default, with Nickname and Actions locked', () => {
    const ids = (keep: (c: (typeof DEFAULT_PLAYER_COLUMNS)[number]) => boolean) =>
      DEFAULT_PLAYER_COLUMNS.filter(keep).map(c => c.id);

    expect(DEFAULT_PLAYER_COLUMNS).toHaveLength(12);
    expect(ids(c => c.isVisible)).toEqual([
      'nickname',
      'status',
      'lastSeen',
      'ban',
      'whitelist',
      'steam64',
      'actions',
    ]);
    expect(ids(c => c.canHide === false)).toEqual(['nickname', 'actions']);
    expect(TRAILING_PLAYER_COLUMN_IDS).toEqual(['actions']);
    expect(PLAYER_COLUMNS_STORAGE_KEY).toBe('dsm.players.table.columns');
  });

  it('labels follow the UI language', async () => {
    const ip = DEFAULT_PLAYER_COLUMNS.find(c => c.id === 'ip');

    await i18n.changeLanguage('uk-UA');

    expect(ip?.label).toBe('IP-адреса');
  });
});
