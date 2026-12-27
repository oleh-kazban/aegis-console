import { describe, expect, it } from 'vitest';

import {
  serverBackupSchema,
  serverRestoreRequestSchema,
  serverWipeRequestSchema,
} from './backup.contract';

const backup = {
  id: 'backup-20261223-101500-123Z.zip',
  createdAt: '2026-12-23T10:15:00.123Z',
  sizeBytes: 1024,
  fileCount: 3,
  reason: 'manual',
};

describe('serverBackupSchema', () => {
  it('accepts a backup, also with an unknown file count', () => {
    expect(serverBackupSchema.parse(backup)).toEqual(backup);
    expect(serverBackupSchema.parse({ ...backup, fileCount: null }).fileCount).toBeNull();
  });

  it.each(['pre-restore', 'pre-wipe'])('accepts the id of a %s safety backup', suffix => {
    const id = `backup-20261223-101500-123Z-${suffix}.zip`;
    expect(serverBackupSchema.safeParse({ ...backup, id }).success).toBe(true);
  });

  it('requires a known reason', () => {
    expect(serverBackupSchema.safeParse({ ...backup, reason: 'auto' }).success).toBe(false);
    expect(serverBackupSchema.safeParse({ ...backup, reason: undefined }).success).toBe(false);
  });

  it.each([
    '../backup-20261223-101500-123Z.zip',
    'backup.zip',
    '.backup-x.tmp',
    'backup-20261223-101500-123Z-pre-x.zip',
  ])('rejects the id %j', id => {
    expect(serverBackupSchema.safeParse({ ...backup, id }).success).toBe(false);
  });
});

describe('restore and wipe requests', () => {
  it.each([
    [serverRestoreRequestSchema, 'CONFIRM_RESTORE', 'CONFIRM_WIPE'],
    [serverWipeRequestSchema, 'CONFIRM_WIPE', 'CONFIRM_RESTORE'],
  ])('accepts only its own keyword %#', (schema, keyword, other) => {
    expect(schema.safeParse({ confirm: keyword }).success).toBe(true);
    for (const confirm of [other, keyword.toLowerCase(), '', undefined]) {
      expect(schema.safeParse({ confirm }).success).toBe(false);
    }
  });
});
