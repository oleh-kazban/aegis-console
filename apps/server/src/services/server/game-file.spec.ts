import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readGameFile } from './game-file';

describe('readGameFile', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-game-file-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns null for a missing file', () => {
    expect(readGameFile(path.join(dir, 'ban.txt'), 'ban.txt')).toBeNull();
  });

  it('names the entry that is not a regular file in the error params', () => {
    const filePath = path.join(dir, 'ban.txt');
    fs.mkdirSync(filePath);

    expect(() => readGameFile(filePath, 'ban.txt')).toThrow(
      expect.objectContaining({
        errorCode: 'CONFIG_PATH_INVALID',
        params: { reason: 'notRegularFile', fileName: 'ban.txt' },
      }),
    );
  });
});
