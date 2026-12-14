import { describe, expect, it } from 'vitest';

import {
  ALICE_GUID,
  ALICE_UID,
  BOB_GUID,
  BOB_UID,
  STEAM_ALICE,
  STEAM_BOB,
} from './__fixtures__/rpt';
import { guidFromSteam64, uidFromSteam64 } from './player-identity';

describe('identifiers derived from a Steam64', () => {
  it.each([
    [STEAM_ALICE, ALICE_GUID, ALICE_UID],
    [STEAM_BOB, BOB_GUID, BOB_UID],
  ])('derives the GUID and UID of %s', (steam64, guid, uid) => {
    expect(guidFromSteam64(steam64)).toBe(guid);
    expect(uidFromSteam64(steam64)).toBe(uid);
  });
});
