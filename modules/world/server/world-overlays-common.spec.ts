import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readFileCapped } from './world-overlays-common';

describe('readFileCapped', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'aegis-capped-'));
    file = path.join(dir, 'data.txt');
    writeFileSync(file, 'abcd');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads a file exactly at the cap', () => {
    expect(readFileCapped(file, 4)).toMatchObject({ text: 'abcd', size: 4 });
  });

  it('returns null text for a file one byte over the cap', () => {
    expect(readFileCapped(file, 3)).toMatchObject({ text: null, size: 4 });
  });
});
