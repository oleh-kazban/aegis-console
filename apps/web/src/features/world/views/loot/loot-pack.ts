export interface PackResolution<P extends { id: string }> {
  activePack: P | null;
  /** The server's world is known and the shown pack, or every installed one, does not match it. */
  mismatch: boolean;
  /** The pack is the first installed one, picked because the world is unknown. */
  guessed: boolean;
}

export function resolveLootPack<P extends { id: string; worldNames?: string[] }>(input: {
  packs: P[];
  selectedMapId: string | null;
  matchedMapId: string | null | undefined;
  worldKnown: boolean;
  worldName?: string | null;
  waiting: boolean;
}): PackResolution<P> {
  const { packs, selectedMapId, matchedMapId, worldKnown, waiting } = input;
  const byId = (id: string | null | undefined) => packs.find(p => p.id === id);
  const chosen = (selectedMapId ? byId(selectedMapId) : undefined) ?? byId(matchedMapId);
  if (chosen) {
    const world = input.worldName?.toLowerCase();
    const compatible =
      chosen.id === matchedMapId ||
      chosen.id.toLowerCase() === world ||
      Boolean(chosen.worldNames?.some(name => name.toLowerCase() === world));
    return { activePack: chosen, mismatch: worldKnown && !compatible, guessed: false };
  }
  if (waiting || packs.length === 0) return { activePack: null, mismatch: false, guessed: false };
  if (worldKnown) return { activePack: null, mismatch: true, guessed: false };
  return { activePack: packs[0], mismatch: false, guessed: true };
}
