import { describe, expect, it } from 'vitest';

import { ALPHA, ban, BRAVO, GUID, row, ROWS, STEAM64, UID } from './__fixtures__/players';
import {
  filterPlayerRows,
  getEmptyState,
  getRowActions,
  type PlayerFilter,
  playerLabel,
  rowDialog,
  toStoppedRows,
} from './players.rows';

const readable = { bansAvailable: true, whitelistAvailable: true };
const keys = (rows: { name: string | null }[]) => rows.map(r => r.name);

describe('filterPlayerRows (AC-3)', () => {
  it.each<[PlayerFilter, (string | null)[]]>([
    ['all', ['Alpha', 'Bravo', null, 'Delta note']],
    ['online', ['Alpha']],
    // Never-seen rows are neither online nor offline.
    ['offline', ['Bravo']],
    ['banned', [null]],
    ['whitelisted', ['Delta note']],
  ])('keeps the rows of "%s" in their order', (filter, expected) => {
    expect(keys(filterPlayerRows(ROWS, filter, ''))).toEqual(expected);
  });

  it('matches nothing for a text no row holds', () => {
    expect(filterPlayerRows(ROWS, 'all', 'zulu')).toEqual([]);
  });

  it('treats a blank search as no search', () => {
    expect(filterPlayerRows(ROWS, 'all', '   ')).toHaveLength(4);
  });
});

describe('getRowActions (AC-12)', () => {
  it.each([
    ['online with GUID', ALPHA, ['addToWhitelist', 'kick', 'ban']],
    ['online banned', { ...ALPHA, ban: ban() }, ['addToWhitelist', 'kick', 'liftBan']],
    ['online without GUID', { ...ALPHA, guid: null }, ['addToWhitelist']],
    ['online without slot', { ...ALPHA, slot: null }, ['addToWhitelist', 'ban']],
    ['never seen with GUID', row({ guid: GUID }), ['addToWhitelist', 'ban']],
    ['UID-only listed', row({ uid: UID, whitelist: { comment: '' } }), ['removeFromWhitelist']],
    ['IP ban', row({ ip: '203.0.113.9', ban: ban({ targetType: 'ip' }) }), ['liftBan']],
  ])('%s', (_label, player, expected) => {
    expect(getRowActions(player, readable)).toEqual(expected);
  });

  it('offers no ban or lift while bans are unknown, but still Kick', () => {
    const flags = { ...readable, bansAvailable: false };

    expect(getRowActions(ALPHA, flags)).toEqual(['addToWhitelist', 'kick']);
    expect(getRowActions({ ...BRAVO, ban: ban() }, flags)).toEqual(['addToWhitelist']);
  });

  it('offers no whitelist action while the whitelist is unknown', () => {
    const flags = { ...readable, whitelistAvailable: false };

    expect(getRowActions({ ...BRAVO, whitelist: { comment: '' } }, flags)).toEqual(['ban']);
  });
});

describe('row dialogs', () => {
  it('bans an offline player by GUID and a connected one by slot', () => {
    expect(rowDialog('ban', ALPHA)).toMatchObject({ player: { slot: 0, guid: ALPHA.guid } });
    expect(rowDialog('ban', { ...BRAVO, slot: 4 })).toMatchObject({ player: { slot: null } });
  });

  it('removes by Steam64 first, so the derived UID goes too', () => {
    expect(rowDialog('removeFromWhitelist', ALPHA)).toMatchObject({ playerId: STEAM64 });
    expect(rowDialog('removeFromWhitelist', row({ uid: UID }))).toMatchObject({ playerId: UID });
  });

  it('lifts the target of the row’s ban', () => {
    expect(rowDialog('liftBan', { ...BRAVO, ban: ban({ target: 'T' }) })).toEqual({
      kind: 'lift',
      target: 'T',
      name: 'Bravo',
    });
  });

  it('prefills an empty note for a row without a nickname', () => {
    expect(rowDialog('addToWhitelist', row({ guid: GUID }))).toEqual({
      kind: 'addWhitelist',
      player: { label: GUID, nickname: '' },
    });
  });

  it.each([
    ['removeFromWhitelist', row()],
    ['kick', { ...ALPHA, guid: null }],
    ['kick', { ...ALPHA, slot: null }],
    ['ban', row()],
    ['liftBan', row()],
  ] as const)('opens nothing for "%s" on a row that lacks what it needs', (action, player) => {
    expect(rowDialog(action, player)).toBeNull();
  });

  it('labels a row by nickname, Steam64, UID, GUID, then IP', () => {
    const known = { name: 'N', steam64: 'S', uid: 'U', guid: 'G', ip: 'I' };

    expect(playerLabel(row(known))).toBe('N');
    expect(playerLabel(row({ ...known, name: null }))).toBe('S');
    expect(playerLabel(row({ uid: 'U', guid: 'G' }))).toBe('U');
    expect(playerLabel(row({ ip: 'I' }))).toBe('I');
    expect(playerLabel(row())).toBe('');
  });
});

describe('toStoppedRows (AC-19)', () => {
  it('shows nobody online, keeping identity and history', () => {
    const [stopped] = toStoppedRows([{ ...ALPHA, lobby: true }]);

    expect(stopped).toEqual({ ...ALPHA, online: false, slot: null, ping: null, lobby: false });
  });
});

describe('getEmptyState (AC-4, AC-20)', () => {
  const base = { ...readable, hasSearch: false, inFilterCount: 0, liveAvailable: true };

  it.each([
    ['a search over rows', 'banned', { hasSearch: true, inFilterCount: 2 }, 'noMatch'],
    ['a search over nothing', 'offline', { hasSearch: true }, 'offline'],
    ['unknown bans', 'banned', { bansAvailable: false }, 'bansUnknown'],
    ['unknown whitelist', 'whitelisted', { whitelistAvailable: false }, 'whitelistUnknown'],
    ['no live list', 'online', { liveAvailable: false }, 'liveUnknown'],
    ['unknown bans elsewhere', 'all', { bansAvailable: false }, 'all'],
  ] as const)('%s', (_label, filter, flags, expected) => {
    expect(getEmptyState({ ...base, ...flags, filter })).toBe(expected);
  });
});
