// Archives the built package for a release and replaces the folder with the extracted archive,
// so that `pnpm smoke:package` then tests what an operator downloads (DSM-00276).
// Usage: node scripts/archive-package.ts (after pnpm build:package)
// Run by plain `node`: erasable TypeScript only, no path aliases.
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';

import { assertReplaceable, packageDir, run, tarCommand } from './package.ts';
import { upperDrive } from './start.ts';

export async function archivePackage(root: string): Promise<string> {
  const out = packageDir(root);
  if (!existsSync(out)) throw new Error(`No package at ${out}. Run \`pnpm build:package\` first.`);
  // A package that ran in place holds keys and a database: those must never be published.
  await assertReplaceable(out);
  const release = path.dirname(out);
  const folder = path.basename(out);
  const windows = process.platform === 'win32';
  const archive = `${out}${windows ? '.zip' : '.tar.gz'}`;
  // `-a` takes the zip format from the name; on Linux the owner of the build host is dropped.
  const create = windows ? ['-a', '-cf'] : ['--owner=0', '--group=0', '--numeric-owner', '-czf'];
  await rm(archive, { force: true });
  run(tarCommand(), [...create, archive, '-C', release, folder], release);
  await rm(out, { recursive: true, force: true });
  run(tarCommand(), ['-xf', archive, '-C', release], release);
  return archive;
}

if (import.meta.main) {
  try {
    const root = upperDrive(path.resolve(import.meta.dirname, '..'));
    console.log(`Package archived: ${await archivePackage(root)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
