// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const workspace = fileURLToPath(new URL('../..', import.meta.url));

let dir: string;

// The config sets the variable when it loads, so each case loads it again.
async function loadedEdition(): Promise<string | undefined> {
  vi.resetModules();
  await import('../../apps/web/vite.config');
  return process.env.VITE_AEGIS_EDITION;
}

beforeEach(async () => {
  // Stubbed so that `unstubAllEnvs` also undoes what the config sets.
  vi.stubEnv('VITE_AEGIS_EDITION', 'shell');
  vi.stubEnv('AEGIS_MODULES_FILE', undefined);
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  dir = await mkdtemp(path.join(workspace, 'tmp', 'vite-config-spec-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe('the web vite config', () => {
  it('hands the edition name of the module list to the app', async () => {
    const list = path.join(dir, 'list.json');
    await writeFile(list, '{"edition":"Lab","modules":[]}');
    vi.stubEnv('AEGIS_MODULES_FILE', list);

    expect(await loadedEdition()).toBe('Lab');
  });

  it('hands over CE without an extra list, whatever the shell says', async () => {
    expect(await loadedEdition()).toBe('CE');
  });
});
