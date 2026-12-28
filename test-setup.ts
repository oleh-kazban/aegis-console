import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

// The default data folder is `manager-data` below the working directory. Run from the workspace
// root, that is the owner's real data. Every spec file therefore gets an empty working directory.
// `process.chdir` is not allowed in worker threads; `path.resolve` reads `process.cwd()`.
const cwd = mkdtempSync(path.join(tmpdir(), 'aegis-test-cwd-'));
process.cwd = () => cwd;
delete process.env.DSM_DATA_DIR;

afterAll(() => {
  try {
    rmSync(cwd, { recursive: true, force: true });
  } catch {
    // Windows: a child process started by the spec (esbuild) can still hold the folder.
  }
});
