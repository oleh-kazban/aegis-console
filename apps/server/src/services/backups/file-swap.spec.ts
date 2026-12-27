import fs from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  applySwap,
  hasPendingSwap,
  pendingSafetyBackupId,
  recoverSwap,
  SWAP_DIR,
  SwapError,
  type SwapItem,
  type SwapOps,
} from './file-swap';

// Replaced file, replaced folder, removed folder, file that did not exist before.
const ITEMS: SwapItem[] = [
  { target: 'serverDZ.cfg', staged: true },
  { target: 'profiles', staged: true },
  { target: 'mpmissions/a/storage_1', staged: false },
  { target: 'whitelist.txt', staged: true },
];
const OLD = {
  'serverDZ.cfg': 'old-config',
  'profiles/p.json': 'old-profile',
  'mpmissions/a/storage_1/players.db': 'old-world',
  'keep.txt': 'kept',
};
const NEW = {
  'serverDZ.cfg': 'new-config',
  'profiles/q.json': 'new-profile',
  'whitelist.txt': 'new-list',
  'keep.txt': 'kept',
};
/** Renames a successful swap of `ITEMS` makes: out, in, out, in, out, in. */
const RENAMES = 6;

describe('file swap', () => {
  let install: string;

  const write = (relative: string, content: string): void => {
    const target = path.join(install, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const tree = (dir = install, prefix = ''): Record<string, string> =>
    Object.fromEntries(
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        const name = `${prefix}${entry.name}`;
        if (entry.name === SWAP_DIR) return [];
        return entry.isDirectory()
          ? Object.entries(tree(full, `${name}/`))
          : [[name, fs.readFileSync(full, 'utf8')]];
      }),
    );
  const stage = () => {
    write(`${SWAP_DIR}/new/0`, 'new-config');
    write(`${SWAP_DIR}/new/1/q.json`, 'new-profile');
    write(`${SWAP_DIR}/new/3`, 'new-list');
  };
  /** Fails the rename calls whose 0-based number `fails` picks. */
  const failing = (fails: (call: number) => boolean): SwapOps => {
    let calls = 0;
    return {
      rename: async (from, to) => {
        if (fails(calls++)) throw Object.assign(new Error('locked'), { code: 'EPERM' });
        await rename(from, to);
      },
    };
  };

  beforeEach(() => {
    install = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-swap-')));
    for (const [name, content] of Object.entries(OLD)) write(name, content);
    stage();
  });

  afterEach(() => fs.rmSync(install, { recursive: true, force: true }));

  it('replaces, removes and adds every item and leaves no working folder', async () => {
    await applySwap(install, ITEMS, 'safety.zip');

    expect(tree()).toEqual(NEW);
    expect(hasPendingSwap(install)).toBe(false);
  });

  it.each([...Array(RENAMES).keys()])(
    'restores the previous state when rename %i fails',
    async index => {
      const error = await applySwap(
        install,
        ITEMS,
        'safety.zip',
        failing(call => call === index),
      ).catch((err: unknown) => err);

      expect(error).toBeInstanceOf(SwapError);
      expect(error).toMatchObject({ rolledBack: true });
      expect(ITEMS.map(item => item.target)).toContain((error as SwapError).path);
      expect(tree()).toEqual(OLD);
      expect(hasPendingSwap(install)).toBe(false);
    },
  );

  it.each([...Array(RENAMES).keys()])(
    'recovers the previous state at the next start after a stop at rename %i',
    async index => {
      // Every later rename fails too, as for a process that died here.
      const error = await applySwap(
        install,
        ITEMS,
        'safety.zip',
        failing(call => call >= index),
      ).catch((err: unknown) => err);

      // Nothing was moved yet at index 0, so there is nothing that could fail to move back.
      if (index > 0) {
        expect(error).toMatchObject({ rolledBack: false });
        expect(hasPendingSwap(install)).toBe(true);
        expect(pendingSafetyBackupId(install)).toBe('safety.zip');
        await recoverSwap(install);
      }

      expect(tree()).toEqual(OLD);
      expect(hasPendingSwap(install)).toBe(false);
    },
  );

  it('can be recovered again after recovery itself fails at any step', async () => {
    for (let step = 0; step < RENAMES; step += 1) {
      stage();
      await applySwap(
        install,
        ITEMS,
        'safety.zip',
        failing(call => call >= RENAMES - 1),
      ).catch(() => undefined);
      await recoverSwap(
        install,
        failing(call => call >= step),
      ).catch(() => undefined);

      await recoverSwap(install);

      expect([step, tree()]).toEqual([step, OLD]);
      expect(hasPendingSwap(install)).toBe(false);
    }
  });

  it('keeps the new state when the stop came after the commit', async () => {
    await applySwap(install, ITEMS, 'safety.zip');
    write(
      `${SWAP_DIR}/journal.json`,
      JSON.stringify({
        version: 1,
        safetyBackupId: 'safety.zip',
        committed: true,
        items: ITEMS.map(item => ({ ...item, existed: true })),
      }),
    );
    write(`${SWAP_DIR}/old/0`, 'old-config');

    await recoverSwap(install);

    expect(tree()).toEqual(NEW);
    expect(hasPendingSwap(install)).toBe(false);
  });

  it('removes unpacked files when nothing was moved yet', async () => {
    await recoverSwap(install);

    expect(tree()).toEqual(OLD);
    expect(hasPendingSwap(install)).toBe(false);
    expect(pendingSafetyBackupId(install)).toBeNull();
  });

  it('never removes what a link inside the working folder points to', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-outside-'));
    fs.writeFileSync(path.join(outside, 'precious'), 'x');
    fs.symlinkSync(outside, path.join(install, SWAP_DIR, 'new', 'link'), 'junction');

    await recoverSwap(install);

    expect(fs.readdirSync(outside)).toEqual(['precious']);
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it.each(['../outside.txt', '.', SWAP_DIR, `${SWAP_DIR}/old/0`])(
    'refuses a journal that names %j and keeps the working folder',
    async target => {
      write(
        `${SWAP_DIR}/journal.json`,
        JSON.stringify({
          version: 1,
          safetyBackupId: 's',
          committed: false,
          items: [{ target, existed: false, staged: true }],
        }),
      );

      await expect(recoverSwap(install)).rejects.toThrow(/may not be changed/);

      expect(hasPendingSwap(install)).toBe(true);
      expect(tree()).toEqual(OLD);
    },
  );

  it.each(['not json', '{"version":2}'])(
    'keeps the working folder for the unreadable journal %j',
    async journal => {
      write(`${SWAP_DIR}/journal.json`, journal);

      await expect(recoverSwap(install)).rejects.toThrow();

      expect(hasPendingSwap(install)).toBe(true);
      expect(tree()).toEqual(OLD);
    },
  );

  it('changes nothing for a target that leaves the install folder through a link', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-outside-'));
    fs.writeFileSync(path.join(outside, 'precious'), 'x');
    fs.symlinkSync(outside, path.join(install, 'linked'), 'junction');

    await expect(
      applySwap(install, [{ target: 'linked/precious', staged: false }], 's'),
    ).rejects.toBeInstanceOf(SwapError);

    expect(fs.readdirSync(outside)).toEqual(['precious']);
    fs.rmSync(outside, { recursive: true, force: true });
  });
});
