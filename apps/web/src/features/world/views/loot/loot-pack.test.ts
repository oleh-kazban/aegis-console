import { describe, expect, it } from 'vitest';

import { resolveLootPack } from './loot-pack';

const A = { id: 'a' };
const B = { id: 'b' };
const base = {
  packs: [A, B],
  selectedMapId: null,
  matchedMapId: null,
  worldKnown: false,
  waiting: false,
};

describe('resolveLootPack', () => {
  it('lets the user pick win over the matched pack and flags an incompatible one', () => {
    expect(
      resolveLootPack({
        ...base,
        selectedMapId: 'b',
        matchedMapId: 'a',
        worldKnown: true,
        worldName: 'alphaland',
      }),
    ).toEqual({ activePack: B, mismatch: true, guessed: false });
  });

  it.each([
    ['worldNames, ignoring case', { id: 'c', worldNames: ['AlphaLand'] }],
    ['id, ignoring case', { id: 'ALPHALAND' }],
  ])('reports no mismatch for a pick compatible by %s', (_label, pick) => {
    expect(
      resolveLootPack({
        ...base,
        packs: [A, pick],
        selectedMapId: pick.id,
        matchedMapId: 'a',
        worldKnown: true,
        worldName: 'alphaland',
      }),
    ).toEqual({ activePack: pick, mismatch: false, guessed: false });
  });

  it('reports no mismatch for a pick while the world is unknown', () => {
    expect(resolveLootPack({ ...base, selectedMapId: 'b', worldName: null })).toEqual({
      activePack: B,
      mismatch: false,
      guessed: false,
    });
  });

  it('uses the pack equal to matchedMapId when nothing is picked', () => {
    expect(resolveLootPack({ ...base, matchedMapId: 'b', worldKnown: true })).toEqual({
      activePack: B,
      mismatch: false,
      guessed: false,
    });
  });

  it('ignores a user pick that is not installed and falls to the matched pack', () => {
    expect(resolveLootPack({ ...base, selectedMapId: 'gone', matchedMapId: 'a' }).activePack).toBe(
      A,
    );
  });

  it('reports a mismatch when the world is known, packs exist and nothing matches', () => {
    expect(resolveLootPack({ ...base, worldKnown: true, matchedMapId: 'gone' })).toEqual({
      activePack: null,
      mismatch: true,
      guessed: false,
    });
  });

  it('guesses the first pack only when the world is unknown', () => {
    expect(resolveLootPack(base)).toEqual({ activePack: A, mismatch: false, guessed: true });
  });

  it('returns no pack and no mismatch while waiting', () => {
    expect(resolveLootPack({ ...base, waiting: true, worldKnown: true })).toEqual({
      activePack: null,
      mismatch: false,
      guessed: false,
    });
  });

  it('returns no mismatch when no packs are installed', () => {
    expect(resolveLootPack({ ...base, packs: [], worldKnown: true })).toEqual({
      activePack: null,
      mismatch: false,
      guessed: false,
    });
  });
});
