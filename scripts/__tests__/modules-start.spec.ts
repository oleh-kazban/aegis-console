import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { start, upperDrive } from '../start';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const FULL = 'modules-external/build-lists/full.json';
// Stands in for Nx: records how it was started and serves nothing.
const NX_STUB = `const fs = require('node:fs');
fs.writeFileSync('serve-record.json', JSON.stringify({
  args: process.argv.slice(2),
  list: process.env.AEGIS_MODULES_FILE ?? null,
  nxRoot: process.env.NX_WORKSPACE_ROOT_PATH,
  leftovers: fs.existsSync('dist'),
}));
process.exit(Number(process.env.STUB_EXIT ?? 0));
`;
const SERVE = ['run-many', '-t', 'serve', '-p', 'server', 'web', '--parallel=2'];

let root: string;

async function put(file: string, content = 'x'): Promise<void> {
  const full = path.join(root, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}
const has = (file: string) => existsSync(path.join(root, file));
const record = async (): Promise<unknown> =>
  JSON.parse(await readFile(path.join(root, 'serve-record.json'), 'utf8'));

beforeEach(async () => {
  vi.stubEnv('AEGIS_MODULES_FILE', undefined);
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  root = await mkdtemp(path.join(workspace, 'tmp', 'start-spec-'));
  await put('modules/build-list.json', '[]');
  await put('node_modules/nx/dist/bin/nx.js', NX_STUB);
  await put('dist/old.js');
  vi.stubEnv('NX_WORKSPACE_ROOT_PATH', undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe('start', () => {
  it('cleans, then serves web and server with the core modules', async () => {
    await expect(start(root)).resolves.toBe(0);

    expect(await record()).toEqual({ args: SERVE, list: null, leftovers: false });
  });

  it('ignores a list left in the shell', async () => {
    vi.stubEnv('AEGIS_MODULES_FILE', 'lists/nope.json');

    await expect(start(root)).resolves.toBe(0);

    expect(await record()).toMatchObject({ list: null });
  });

  it('serves with the list it is given, whatever the shell says', async () => {
    await put(FULL, '{"edition":"Lab","modules":[]}');
    vi.stubEnv('AEGIS_MODULES_FILE', 'lists/nope.json');

    await start(root, FULL);

    expect(await record()).toEqual({ args: SERVE, list: FULL, leftovers: false });
  });

  it('names a missing list, serves nothing, removes nothing and clones nothing', async () => {
    await expect(start(root, FULL)).rejects.toThrow(path.join(root, FULL));

    expect(has('serve-record.json')).toBe(false);
    expect(has('dist/old.js')).toBe(true);
    expect(has('modules-external')).toBe(false);
  });

  it('returns the exit status of the servers', async () => {
    vi.stubEnv('STUB_EXIT', '3');

    await expect(start(root)).resolves.toBe(3);
  });
});

describe('upperDrive', () => {
  it.each([
    ['d:\\Aegis', 'D:\\Aegis'],
    ['D:\\Aegis', 'D:\\Aegis'],
    ['/home/d:x/aegis', '/home/d:x/aegis'],
    ['aegis', 'aegis'],
  ])('turns %s into %s', (from, to) => {
    expect(upperDrive(from)).toBe(to);
  });
});

describe('node scripts/start.ts', () => {
  // A copy of the scripts in the temporary folder, which makes that folder their checkout.
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(root, 'scripts/start.ts'), ...args], {
      cwd: root,
      encoding: 'utf8',
    });

  beforeEach(async () => {
    await mkdir(path.join(root, 'scripts'));
    for (const file of ['start.ts', 'clean.ts', 'modules.ts']) {
      await copyFile(path.join(workspace, 'scripts', file), path.join(root, 'scripts', file));
    }
  });

  it('gives Nx an inherited workspace root with an uppercase drive letter', async () => {
    vi.stubEnv('NX_WORKSPACE_ROOT_PATH', 'd:\\Aegis');

    const result = run();

    expect(result.status, result.stderr).toBe(0);
    expect(await record()).toMatchObject({ nxRoot: 'D:\\Aegis' });
  });

  it('passes its argument on as the module list', async () => {
    await put(FULL, '[]');

    const result = run(FULL);

    expect(result.status, result.stderr).toBe(0);
    expect(await record()).toMatchObject({ list: FULL });
  });

  it('exits non-zero and names the missing list', () => {
    const result = run(FULL);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('full.json');
    expect(has('serve-record.json')).toBe(false);
  });

  it('is what start and start:full run in package.json', async () => {
    const { scripts } = JSON.parse(
      await readFile(path.join(workspace, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };

    expect(scripts.start).toBe('node scripts/start.ts');
    expect(scripts['start:full']).toBe(`node scripts/start.ts ${FULL}`);
  });
});
