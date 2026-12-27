import { existsSync, readFileSync } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

import { isPathContainedWithin } from '../server/server-path-safety';

/**
 * The only code that changes server files. Staged files wait in `new/`, replaced ones in `old/`,
 * and the journal says how to get back. It lives in the install folder, so every move is a rename.
 */
export const SWAP_DIR = '.aegis-swap';
const JOURNAL = 'journal.json';
const RETRY_CODES = ['EPERM', 'EBUSY', 'EACCES'];

export interface SwapItem {
  /** Real path relative to the install folder, with `/` separators. */
  target: string;
  /** `new/<index>` replaces the target; without it the target is removed. */
  staged: boolean;
}

export interface SwapOps {
  rename: (from: string, to: string) => Promise<void>;
}

const journalSchema = z.object({
  version: z.literal(1),
  safetyBackupId: z.string(),
  committed: z.boolean(),
  items: z.array(z.object({ target: z.string(), existed: z.boolean(), staged: z.boolean() })),
});
type Journal = z.infer<typeof journalSchema>;

export class SwapError extends Error {
  constructor(
    /** The target that could not be moved, relative to the install folder. */
    readonly path: string,
    /** False when the previous state could not be restored; `SWAP_DIR` is then kept. */
    readonly rolledBack: boolean,
    cause: unknown,
  ) {
    super(`Could not replace or delete '${path}'.`, { cause });
    this.name = 'SwapError';
  }
}

const defaultOps: SwapOps = {
  async rename(from, to) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await rename(from, to);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? '';
        if (attempt >= 3 || !RETRY_CODES.includes(code)) throw err;
        await delay(200);
      }
    }
  },
};

/** Makes a rename survive a power loss. Windows cannot open a folder for this. */
export async function syncDirectory(dir: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(dir, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export const stagedPath = (installReal: string, index: number): string =>
  path.join(installReal, SWAP_DIR, 'new', String(index));

export function hasPendingSwap(installPath: string): boolean {
  return existsSync(path.join(installPath, SWAP_DIR));
}

/** The safety backup an unfinished change needs, or `null`. */
export function pendingSafetyBackupId(installPath: string): string | null {
  try {
    const text = readFileSync(path.join(installPath, SWAP_DIR, JOURNAL), 'utf8');
    return journalSchema.parse(JSON.parse(text)).safetyBackupId;
  } catch {
    // No journal, so nothing was moved yet.
    return null;
  }
}

export async function removeSwapDir(installReal: string): Promise<void> {
  // Removes links, never what they point to.
  await rm(path.join(installReal, SWAP_DIR), { recursive: true, force: true, maxRetries: 3 });
}

async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

async function writeJournal(installReal: string, journal: Journal): Promise<void> {
  const dir = path.join(installReal, SWAP_DIR);
  const tmp = path.join(dir, `${JOURNAL}.tmp`);
  const handle = await open(tmp, 'w', 0o600);
  try {
    await handle.writeFile(JSON.stringify(journal));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, path.join(dir, JOURNAL));
  await syncDirectory(dir);
}

/** A journal is read from disk: a target may only name something inside the install folder. */
async function resolveTarget(installReal: string, relative: string): Promise<string> {
  const target = path.resolve(installReal, relative);
  const outside = () => new Error(`The journal names '${relative}', which may not be changed.`);
  if (
    !isPathContainedWithin(target, installReal, process.platform) ||
    isPathContainedWithin(target, path.join(installReal, SWAP_DIR), process.platform, true)
  ) {
    throw outside();
  }
  let parent = path.dirname(target);
  while (!(await exists(parent))) parent = path.dirname(parent);
  if (!isPathContainedWithin(await realpath(parent), installReal, process.platform, true)) {
    throw outside();
  }
  return target;
}

/** Finishes a committed change or undoes an unfinished one. Safe to run again after a failure. */
export async function recoverSwap(installReal: string, ops: SwapOps = defaultOps): Promise<void> {
  const dir = path.join(installReal, SWAP_DIR);
  let text: string;
  try {
    text = await readFile(path.join(dir, JOURNAL), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    // Without a journal nothing was moved.
    return removeSwapDir(installReal);
  }
  const journal = journalSchema.parse(JSON.parse(text));
  if (!journal.committed) {
    await mkdir(path.join(dir, 'new'), { recursive: true });
    for (const [index, item] of journal.items.entries()) {
      const target = await resolveTarget(installReal, item.target);
      const old = path.join(dir, 'old', String(index));
      const staged = stagedPath(installReal, index);
      if (await exists(old)) {
        if (await exists(target)) await ops.rename(target, staged);
        await ops.rename(old, target);
      } else if (!item.existed && (await exists(target)) && !(await exists(staged))) {
        await ops.rename(target, staged);
      }
    }
  }
  await removeSwapDir(installReal);
}

/**
 * Replaces or removes every item, or none of them. Returns why the swap folder of a completed
 * change could not be removed, which blocks the server until a start of Aegis removes it.
 */
export async function applySwap(
  installReal: string,
  items: readonly SwapItem[],
  safetyBackupId: string,
  ops: SwapOps = defaultOps,
): Promise<Error | undefined> {
  const dir = path.join(installReal, SWAP_DIR);
  let current = items[0]?.target ?? SWAP_DIR;
  try {
    await mkdir(path.join(dir, 'old'), { recursive: true });
    const journal: Journal = { version: 1, safetyBackupId, committed: false, items: [] };
    for (const item of items) {
      current = item.target;
      const existed = await exists(await resolveTarget(installReal, item.target));
      journal.items.push({ ...item, existed });
    }
    await writeJournal(installReal, journal);

    const changed = new Set([path.join(dir, 'old')]);
    for (const [index, item] of journal.items.entries()) {
      current = item.target;
      const target = path.resolve(installReal, item.target);
      if (item.existed) await ops.rename(target, path.join(dir, 'old', String(index)));
      if (item.staged) {
        await mkdir(path.dirname(target), { recursive: true });
        await ops.rename(stagedPath(installReal, index), target);
      }
      changed.add(path.dirname(target));
    }
    for (const folder of changed) await syncDirectory(folder);
    await writeJournal(installReal, { ...journal, committed: true });
  } catch (err) {
    try {
      await recoverSwap(installReal, ops);
    } catch {
      // The journal stays; the next start of Aegis tries again.
      throw new SwapError(current, false, err);
    }
    throw new SwapError(current, true, err);
  }
  return removeSwapDir(installReal).then(
    () => undefined,
    (err: Error) => err,
  );
}
