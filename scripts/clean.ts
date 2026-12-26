// Removes what an earlier build left: the generated module files and `dist/`.
// Run by plain `node`: erasable TypeScript only, no path aliases.
import { rm } from 'node:fs/promises';
import path from 'node:path';

import { GENERATED_FILES, resolveModules } from './modules.ts';

export async function clean(root: string): Promise<void> {
  // A bad or missing module list stops here, before anything is removed.
  await resolveModules(root);
  for (const target of [...GENERATED_FILES, 'dist']) {
    await rm(path.join(root, target), { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await clean(path.resolve(import.meta.dirname, '..'));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
