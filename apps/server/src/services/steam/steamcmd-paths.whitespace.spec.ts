import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { requireSteamCmdPath, resolveSteamCmdBinary, steamCmdWorkingDir } from './steamcmd-paths';

// AC-2, AC-3: the file started is the file checked; a stored row may already carry a space.

const BINARY = '/opt/dayz-x/steamcmd.sh';

describe('steamcmd-paths whitespace', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-ws-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('requireSteamCmdPath (AC-2)', () => {
    it.each([
      ['a trailing space', `${BINARY} `],
      ['a leading space', ` ${BINARY}`],
      ['a non-breaking space', `${BINARY}\u00a0`],
    ])('returns the trimmed path for %s', (_name, stored) => {
      expect(requireSteamCmdPath(stored)).toBe(BINARY);
    });

    it('returns a clean path unchanged', () => {
      expect(requireSteamCmdPath(BINARY)).toBe(BINARY);
    });
  });

  describe('resolveSteamCmdBinary (AC-2)', () => {
    it('resolves the trimmed file for a stored path with a trailing space', async () => {
      const bin = path.join(dir, 'steamcmd-bin');
      fs.writeFileSync(bin, '');

      expect(await resolveSteamCmdBinary(`${bin} `)).toBe(path.resolve(bin));
    });
  });

  describe('steamCmdWorkingDir (AC-3)', () => {
    it('uses the trimmed meta path when the folder exists', async () => {
      expect(await steamCmdWorkingDir(`${dir} `, BINARY)).toBe(dir);
    });

    it('falls back to the binary folder when the meta path is whitespace only', async () => {
      expect(await steamCmdWorkingDir('   ', BINARY)).toBe(path.dirname(BINARY));
    });
  });
});
