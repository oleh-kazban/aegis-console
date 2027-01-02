// What `aegis service` needs on both Windows and Linux.
import { lstat, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';

import { nodeProcessSystem } from '@aegis/platform';

import { CONFIG_KEYS, PATH_KEYS, readConfigFile } from '../../config/config-file';
import type { EnvConfig } from '../../config/env';

export interface ServiceDeps {
  root: string;
  /** The environment of the shell, without the config file. */
  env: Record<string, string | undefined>;
  run: (
    command: string,
    args: readonly string[],
  ) => Promise<{ code: number | null; stdout: string }>;
  out: (line: string) => void;
  err: (line: string) => void;
  portFree: (host: string, port: number) => Promise<boolean>;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

/** Long: rewriting the rights of a large SteamCMD tree takes minutes. */
const COMMAND_TIMEOUT_MS = 30 * 60_000;

/** The dependencies that are the machine itself. */
export function hostServiceDeps(): Pick<
  ServiceDeps,
  'run' | 'portFree' | 'fetch' | 'sleep' | 'now'
> {
  return {
    run: async (command, args) => {
      const { code, stdout } = await nodeProcessSystem.execFile(command, args, COMMAND_TIMEOUT_MS);
      return { code, stdout };
    },
    portFree: (host, port) =>
      new Promise(resolve => {
        const probe = createServer();
        probe.once('error', () => resolve(false));
        probe.listen(port, host, () => probe.close(() => resolve(true)));
      }),
    fetch,
    sleep: nodeProcessSystem.sleep,
    now: nodeProcessSystem.now,
  };
}

export type Outcome = 0 | 1;

const HEALTH_TIMEOUT_MS = 60_000;

/** Settings of the shell that the service would not see. */
export function shellOnlySettings(deps: ServiceDeps): string[] {
  const file = readConfigFile(deps.root);
  const shell = Object.entries(deps.env);
  return CONFIG_KEYS.filter(key => {
    const value = shell.find(([name]) => name.toUpperCase() === key)?.[1]?.trim();
    if (!value) return false;
    return (PATH_KEYS.has(key) ? path.resolve(value) : value) !== file[key];
  });
}

/** Whether `child` is `parent` or inside it. */
export function holds(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * The first link in the folder, itself included: `icacls /T` follows junctions and would rewrite
 * the rights of their targets. Its own walk, because `readdir` with `recursive` follows them too.
 * `skip` accepts a link inside the folder; `prune` is a folder inside that is not walked.
 */
export async function findLink(
  folder: string,
  skip?: (link: string) => Promise<boolean> | boolean,
  prune?: string,
): Promise<string | undefined> {
  if ((await lstat(folder)).isSymbolicLink()) return folder;
  const stack = [folder];
  for (let dir = stack.pop(); dir !== undefined; dir = stack.pop()) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        if (!(await skip?.(file))) return file;
      } else if (entry.isDirectory() && file !== prune) {
        stack.push(file);
      }
    }
  }
  return undefined;
}

export async function answers(deps: ServiceDeps, config: EnvConfig): Promise<boolean> {
  const host = ['0.0.0.0', '::'].includes(config.HOST) ? '127.0.0.1' : config.HOST;
  const address = host.includes(':') ? `[${host}]` : host;
  const url = `http://${address}:${config.PORT}/api/v1/health`;
  const deadline = deps.now() + HEALTH_TIMEOUT_MS;
  for (let left = HEALTH_TIMEOUT_MS; left > 0; left = deadline - deps.now()) {
    try {
      const signal = AbortSignal.timeout(Math.min(left, 5_000));
      if ((await deps.fetch(url, { signal })).ok) return true;
    } catch {
      // Not listening yet.
    }
    await deps.sleep(1_000);
  }
  return false;
}

export async function reported(
  command: () => Promise<Outcome>,
  deps: ServiceDeps,
): Promise<Outcome> {
  try {
    return await command();
  } catch (error) {
    deps.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
