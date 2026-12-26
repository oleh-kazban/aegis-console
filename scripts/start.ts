// Cleans, then serves web and server with the core modules plus those of an optional list.
// Usage: node scripts/start.ts [module-list]
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { clean } from './clean.ts';

/** Vite loads some modules twice under a lowercase Windows drive letter. */
export function upperDrive(dir: string): string {
  return dir.replace(/^[a-z](?=:)/, letter => letter.toUpperCase());
}

export async function start(root: string, list?: string): Promise<number> {
  // Only the argument names extra modules, never a value left in the shell.
  delete process.env.AEGIS_MODULES_FILE;
  if (list !== undefined) process.env.AEGIS_MODULES_FILE = list;
  // IDE terminals set this with a lowercase drive, and Nx prefers it over `cwd`.
  const nxRoot = process.env.NX_WORKSPACE_ROOT_PATH;
  if (nxRoot !== undefined) process.env.NX_WORKSPACE_ROOT_PATH = upperDrive(nxRoot);
  await clean(root);
  const nx = path.join(root, 'node_modules/nx/dist/bin/nx.js');
  const result = spawnSync(
    process.execPath,
    [nx, 'run-many', '-t', 'serve', '-p', 'server', 'web', '--parallel=2'],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (import.meta.main) {
  try {
    const root = upperDrive(path.resolve(import.meta.dirname, '..'));
    process.exitCode = await start(root, process.argv[2]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
