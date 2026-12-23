import { describe, expect, it } from 'vitest';

import { serverBackupSchema } from './backup.contract';

const backup = {
  id: 'backup-20261223-101500-123Z.zip',
  createdAt: '2026-12-23T10:15:00.123Z',
  sizeBytes: 1024,
  fileCount: 3,
};

describe('serverBackupSchema', () => {
  it('accepts a backup, also with an unknown file count', () => {
    expect(serverBackupSchema.parse(backup)).toEqual(backup);
    expect(serverBackupSchema.parse({ ...backup, fileCount: null }).fileCount).toBeNull();
  });

  it.each(['../backup-20261223-101500-123Z.zip', 'backup.zip', '.backup-x.tmp'])(
    'rejects the id %j',
    id => {
      expect(serverBackupSchema.safeParse({ ...backup, id }).success).toBe(false);
    },
  );
});
