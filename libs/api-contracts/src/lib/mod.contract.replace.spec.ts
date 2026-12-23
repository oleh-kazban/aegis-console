import { describe, expect, it } from 'vitest';

import {
  MOD_INSTALL_STATUS,
  MOD_INSTALL_STATUS_VALUES,
  modInstallStatusSchema,
  replaceRealFolderItemSchema,
  replaceRealFoldersResponseSchema,
  replaceRealFoldersSchema,
} from './mod.contract';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = (count: number) => Array.from({ length: count }, (_, i) => uuid(i + 1));

describe('replaceRealFoldersSchema', () => {
  it('accepts one id', () => {
    expect(replaceRealFoldersSchema.safeParse({ modIds: ids(1) }).success).toBe(true);
  });

  it('accepts exactly 200 ids', () => {
    expect(replaceRealFoldersSchema.safeParse({ modIds: ids(200) }).success).toBe(true);
  });

  it('rejects 201 ids', () => {
    expect(replaceRealFoldersSchema.safeParse({ modIds: ids(201) }).success).toBe(false);
  });

  it('rejects an empty list', () => {
    expect(replaceRealFoldersSchema.safeParse({ modIds: [] }).success).toBe(false);
  });

  it('rejects a missing list and a non-uuid id', () => {
    expect(replaceRealFoldersSchema.safeParse({}).success).toBe(false);
    expect(replaceRealFoldersSchema.safeParse({ modIds: ['nope'] }).success).toBe(false);
  });
});

describe('real_folder install status', () => {
  it('is part of the install status enum', () => {
    expect(MOD_INSTALL_STATUS.REAL_FOLDER).toBe('real_folder');
    expect(MOD_INSTALL_STATUS_VALUES).toContain('real_folder');
    expect(modInstallStatusSchema.safeParse('real_folder').success).toBe(true);
  });
});

describe('replace response schemas', () => {
  const item = { modId: uuid(1), name: 'CF', folderName: '@CF' };

  it.each(['replaced', 'awaiting_download', 'skipped', 'failed'])('accepts outcome %s', outcome => {
    expect(replaceRealFolderItemSchema.safeParse({ ...item, outcome }).success).toBe(true);
  });

  it('rejects an unknown outcome', () => {
    expect(replaceRealFolderItemSchema.safeParse({ ...item, outcome: 'other' }).success).toBe(
      false,
    );
  });

  it('rejects a reason over 300 characters', () => {
    const reason = 'x'.repeat(301);
    expect(
      replaceRealFolderItemSchema.safeParse({ ...item, outcome: 'failed', reason }).success,
    ).toBe(false);
  });

  it('accepts a response with only results', () => {
    const parsed = replaceRealFoldersResponseSchema.parse({
      results: [{ ...item, outcome: 'replaced', backupName: '@CF.bak-20261223-101500' }],
    });
    expect(parsed.task).toBeUndefined();
    expect(parsed.downloadError).toBeUndefined();
  });

  it('accepts a downloadError', () => {
    expect(
      replaceRealFoldersResponseSchema.safeParse({ results: [], downloadError: 'busy' }).success,
    ).toBe(true);
  });
});
