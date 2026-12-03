import { describe, expect, it } from 'vitest';

import {
  MOD_LOAD_TARGET,
  MOD_SOURCE_TYPE,
  type WorkshopResolvedItemDto,
} from '@aegis/api-contracts';

import {
  formatModSize,
  LOAD_TARGET_OPTIONS,
  MODAL_TITLE_BY_TARGET,
  toBatchAddMods,
  toggleIdInSet,
  validateLocalModForm,
} from './add-mod.utils';

const MB = 1024 * 1024;

describe('add-mod.utils', () => {
  describe('constants', () => {
    it('offers client and server, and server-only load targets', () => {
      expect(LOAD_TARGET_OPTIONS).toEqual([
        { value: MOD_LOAD_TARGET.CLIENT_SERVER, label: 'Client & Server (-mod=)' },
        { value: MOD_LOAD_TARGET.SERVER_ONLY, label: 'Server Only (-serverMod=)' },
      ]);
    });

    it('titles the modal by load target', () => {
      expect(MODAL_TITLE_BY_TARGET).toEqual({
        [MOD_LOAD_TARGET.CLIENT_SERVER]: 'Add Client & Server Mod',
        [MOD_LOAD_TARGET.SERVER_ONLY]: 'Add Server-Only Mod',
        [MOD_LOAD_TARGET.CLIENT_OPTIONAL]: 'Add Client-Optional Mod',
      });
    });
  });

  describe('formatModSize', () => {
    it.each([
      [null, 'Unknown size'],
      [0, 'Unknown size'],
      [-5, 'Unknown size'],
      [5 * MB, '5.0 MB'],
      [1.25 * MB, '1.3 MB'],
      [1023 * MB, '1023.0 MB'],
      [1024 * MB, '1.00 GB'],
      [1536 * MB, '1.50 GB'],
    ])('formats %s as %s', (bytes, expected) => {
      expect(formatModSize(bytes)).toBe(expected);
    });
  });

  describe('toggleIdInSet', () => {
    it('adds a missing id without mutating the input', () => {
      const prev = new Set(['a']);
      const next = toggleIdInSet(prev, 'b');
      expect([...next]).toEqual(['a', 'b']);
      expect([...prev]).toEqual(['a']);
    });

    it('removes a present id without mutating the input', () => {
      const prev = new Set(['a', 'b']);
      const next = toggleIdInSet(prev, 'a');
      expect([...next]).toEqual(['b']);
      expect(prev.has('a')).toBe(true);
    });
  });

  describe('validateLocalModForm', () => {
    it('accepts a name and an @folder', () => {
      expect(validateLocalModForm({ name: 'Scripts', folderName: '@Scripts' })).toEqual({});
    });

    it('requires a name and a folder name', () => {
      expect(validateLocalModForm({ name: '  ', folderName: '  ' })).toEqual({
        name: 'Mod name is required.',
        folderName: 'Mod folder name is required.',
      });
    });

    it.each(['Scripts', '@'])('rejects folder %s without @ plus a character', folder => {
      expect(validateLocalModForm({ name: 'x', folderName: folder }).folderName).toBe(
        'Mod folder name must start with @ and include at least one character.',
      );
    });

    it.each(['@a..b', '@a;b', '@a/b', '@a\\b', '@a\0b'])(
      'rejects forbidden characters in %j',
      folder => {
        expect(validateLocalModForm({ name: 'x', folderName: folder }).folderName).toBe(
          'Mod folder name contains forbidden characters.',
        );
      },
    );

    it('trims the folder name before checking it', () => {
      expect(validateLocalModForm({ name: 'x', folderName: '  @ok  ' })).toEqual({});
    });
  });

  describe('toBatchAddMods', () => {
    const item: WorkshopResolvedItemDto = {
      workshopId: '1559212036',
      name: 'CF',
      suggestedFolderName: '@CF',
      shortDescription: null,
      previewUrl: null,
      sizeBytes: 5 * MB,
      remoteUpdatedAt: '2026-11-10T10:00:00.000Z',
    };

    it('maps each item to a workshop add payload', () => {
      expect(toBatchAddMods([item], MOD_LOAD_TARGET.SERVER_ONLY, true)).toEqual([
        {
          sourceType: MOD_SOURCE_TYPE.WORKSHOP,
          workshopId: '1559212036',
          name: 'CF',
          folderName: '@CF',
          loadTarget: MOD_LOAD_TARGET.SERVER_ONLY,
          enabled: true,
          sizeBytes: 5 * MB,
          remoteUpdatedAt: '2026-11-10T10:00:00.000Z',
          markAsInstalled: true,
        },
      ]);
    });

    it('keeps order and passes markAsInstalled false through', () => {
      const second = { ...item, workshopId: '1564026768', name: 'COT' };
      const mods = toBatchAddMods([item, second], MOD_LOAD_TARGET.CLIENT_SERVER, false);
      expect(mods.map(m => m.workshopId)).toEqual(['1559212036', '1564026768']);
      expect(mods.every(m => m.markAsInstalled === false)).toBe(true);
    });

    it('returns an empty list for no items', () => {
      expect(toBatchAddMods([], MOD_LOAD_TARGET.CLIENT_SERVER, false)).toEqual([]);
    });
  });
});
