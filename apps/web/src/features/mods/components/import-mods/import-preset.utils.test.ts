import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ImportServerModsResponseDto, ModPresetDto, ServerModDto } from '@aegis/api-contracts';
import { notifySuccess } from '@aegis/web/core';

import {
  computeDiff,
  dedupePresetEntries,
  EMPTY_DIFF,
  FILE_READ_ERROR,
  getPresetWorkshopIds,
  notifyImportSuccess,
  parseAndValidatePreset,
} from './import-preset.utils';

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return { ...actual, notifySuccess: vi.fn() };
});

const NOW_ISO = '2026-11-10T10:00:00.000Z';

function makeMod(overrides: Partial<ServerModDto>): ServerModDto {
  return {
    id: '22222222-2222-4222-8222-222222222221',
    serverId: '11111111-1111-4111-a111-111111111111',
    sourceType: 'workshop',
    loadTarget: 'client_server',
    workshopId: '1559212036',
    workshopUrl: null,
    folderName: '@CF',
    name: 'Community Framework',
    sizeBytes: null,
    remoteUpdatedAt: NOW_ISO,
    remoteCheckedAt: null,
    syncedWorkshopUpdatedAt: NOW_ISO,
    lastSyncedAt: NOW_ISO,
    syncStatus: 'up_to_date',
    enabled: true,
    loadOrder: 0,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

const installedCf = makeMod({});
const installedOld = makeMod({ workshopId: '99999', name: 'Old Workshop Mod' });
const installedLocal = makeMod({ sourceType: 'local', workshopId: null, name: 'Local Mod' });

describe('FILE_READ_ERROR and EMPTY_DIFF', () => {
  it('exposes the file read error copy', () => {
    expect(FILE_READ_ERROR).toBe('Could not read the selected file. Try selecting it again.');
  });

  it('exposes an empty diff', () => {
    expect(EMPTY_DIFF).toEqual({
      diffItems: [],
      newCount: 0,
      installedCount: 0,
      removedCount: 0,
      duplicateCount: 0,
    });
  });
});

describe('parseAndValidatePreset', () => {
  it('returns no preset and no error for blank text', () => {
    expect(parseAndValidatePreset('   ')).toEqual({ preset: null, error: null });
  });

  it('reports invalid JSON syntax', () => {
    const result = parseAndValidatePreset('{ nope');
    expect(result.preset).toBeNull();
    expect(result.error).toMatch(/^Invalid JSON syntax: /);
  });

  it('prefixes a schema issue with its path', () => {
    const result = parseAndValidatePreset(
      JSON.stringify({ steamWsMods: [{ workshopId: '1559212036' }], steamWsServerMods: [] }),
    );
    expect(result.preset).toBeNull();
    expect(result.error).toMatch(/^steamWsMods\.0\.name: /);
  });

  it('rejects a preset with no mods', () => {
    const result = parseAndValidatePreset(
      JSON.stringify({ steamWsMods: [], steamWsServerMods: [] }),
    );
    expect(result).toEqual({
      preset: null,
      error: 'Preset contains no mods (both steamWsMods and steamWsServerMods are empty).',
    });
  });

  it('returns the parsed preset for valid input', () => {
    const result = parseAndValidatePreset(
      JSON.stringify({ steamWsMods: [{ workshopId: '1559212036', name: 'CF' }] }),
    );
    expect(result.error).toBeNull();
    expect(result.preset?.steamWsMods).toEqual([{ workshopId: '1559212036', name: 'CF' }]);
  });
});

const preset: ModPresetDto = {
  steamWsMods: [
    { workshopId: '1559212036', name: 'CF' },
    { workshopId: '1559212036', name: 'CF again' },
  ],
  steamWsServerMods: [
    { workshopId: '1559212036', name: 'CF as server' },
    { workshopId: '555', name: 'Server Only' },
  ],
};

describe('dedupePresetEntries', () => {
  it('lists client mods first and keeps the first occurrence of each Workshop ID', () => {
    const { entries, duplicateCount } = dedupePresetEntries(preset);
    expect(entries).toEqual([
      { workshopId: '1559212036', name: 'CF', loadTarget: 'client_server' },
      { workshopId: '555', name: 'Server Only', loadTarget: 'server_only' },
    ]);
    expect(duplicateCount).toBe(2);
  });

  it('reports zero duplicates for unique entries', () => {
    const { entries, duplicateCount } = dedupePresetEntries({
      steamWsMods: [{ workshopId: '1', name: 'A' }],
      steamWsServerMods: [{ workshopId: '2', name: 'B' }],
    });
    expect(entries).toHaveLength(2);
    expect(duplicateCount).toBe(0);
  });
});

describe('getPresetWorkshopIds', () => {
  it('returns the unique Workshop IDs', () => {
    expect(getPresetWorkshopIds(preset)).toEqual(new Set(['1559212036', '555']));
  });
});

describe('computeDiff', () => {
  const installedMods = [installedCf, installedOld, installedLocal];
  const installedIds = new Set(['1559212036', '99999']);

  it('returns the empty diff without a preset', () => {
    expect(computeDiff(null, installedMods, installedIds, 'merge')).toBe(EMPTY_DIFF);
  });

  it('marks installed and new entries and never lists removals in merge mode', () => {
    const diff = computeDiff(preset, installedMods, installedIds, 'merge');
    expect(diff.diffItems.map(i => [i.workshopId, i.status])).toEqual([
      ['1559212036', 'installed'],
      ['555', 'new'],
    ]);
    expect(diff).toMatchObject({
      newCount: 1,
      installedCount: 1,
      removedCount: 0,
      duplicateCount: 2,
    });
  });

  it('lists installed workshop mods missing from the preset as removed in replace mode', () => {
    const diff = computeDiff(preset, installedMods, installedIds, 'replace');
    expect(diff.diffItems.map(i => [i.workshopId, i.status])).toEqual([
      ['1559212036', 'installed'],
      ['555', 'new'],
      ['99999', 'removed'],
    ]);
    expect(diff.removedCount).toBe(1);
  });

  it('never removes local mods in replace mode', () => {
    const diff = computeDiff(preset, [installedLocal], new Set(), 'replace');
    expect(diff.removedCount).toBe(0);
    expect(diff.diffItems.every(i => i.status !== 'removed')).toBe(true);
  });
});

describe('notifyImportSuccess', () => {
  beforeEach(() => {
    vi.mocked(notifySuccess).mockClear();
  });

  const response = (overrides: Partial<ImportServerModsResponseDto>): ImportServerModsResponseDto =>
    ({
      added: [],
      skippedCount: 0,
      removedCount: 0,
      mods: [],
      ...overrides,
    }) as ImportServerModsResponseDto;

  it('notifies MODS_BATCH_ADDED with added and skipped counts in merge mode', () => {
    const data = response({ added: [installedOld], skippedCount: 3 });
    notifyImportSuccess(data, preset, 'merge');
    expect(notifySuccess).toHaveBeenCalledWith('MODS_BATCH_ADDED', {
      addedCount: 1,
      skippedCount: 3,
    });
  });

  it('notifies MODS_PRESET_REPLACED with added, kept and removed counts in replace mode', () => {
    const presetMod = makeMod({ workshopId: '555', name: 'Server Only' });
    const data = response({
      added: [presetMod],
      removedCount: 4,
      mods: [installedCf, presetMod, installedLocal],
    });
    notifyImportSuccess(data, preset, 'replace');
    expect(notifySuccess).toHaveBeenCalledWith('MODS_PRESET_REPLACED', {
      addedCount: 1,
      keptCount: 1,
      removedCount: 4,
    });
  });
});
