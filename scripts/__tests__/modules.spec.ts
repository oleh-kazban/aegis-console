import { spawnSync } from 'node:child_process';
import { existsSync, symlinkSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { generate, hashModules, resolveModules } from '../modules';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const script = path.join(workspace, 'scripts/modules.ts');

const SERVER_OUT = 'apps/server/src/modules.generated.ts';
const WEB_OUT = 'apps/web/src/modules.generated.ts';
const CSS_OUT = 'apps/web/src/styles/modules.generated.css';
const TSCONFIG_OUT = 'modules/tsconfig.generated.json';
const OUTPUTS = [SERVER_OUT, WEB_OUT, CSS_OUT, TSCONFIG_OUT];

let root: string;

async function put(file: string, content: string): Promise<void> {
  const full = path.join(root, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}

const list = (...ids: string[]) => put('modules/build-list.json', JSON.stringify(ids));
const manifest = (dir: string, id: string) =>
  put(`${dir}/manifest.ts`, `export const manifest = { id: '${id}' };\n`);
const read = (file: string) => readFile(path.join(root, file), 'utf8');

async function expectFailure(...parts: string[]): Promise<void> {
  const error = await generate(root).then(
    () => new Error('generate succeeded'),
    (reason: Error) => reason,
  );
  for (const part of ['Module build list', ...parts]) expect(error.message).toContain(part);
  expect(OUTPUTS.filter(file => existsSync(path.join(root, file)))).toEqual([]);
}

beforeEach(async () => {
  vi.stubEnv('AEGIS_MODULES_FILE', undefined);
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  root = await mkdtemp(path.join(workspace, 'tmp', 'modules-spec-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe('an empty list', () => {
  it('generates empty module arrays and a style file with no source, without modules-external', async () => {
    await list();

    await generate(root);

    expect(await read(SERVER_OUT)).toMatch(/export const modules[^=]*= \[\s*\];/);
    expect(await read(WEB_OUT)).toMatch(/export const modules[^=]*= \[\s*\];/);
    expect(await read(CSS_OUT)).not.toContain('@source');
    expect(await read(TSCONFIG_OUT)).not.toContain('modules-external');
  });

  it('does not rewrite files whose content is unchanged', async () => {
    await list();
    await generate(root);
    const before = (await stat(path.join(root, SERVER_OUT))).mtimeMs;

    await generate(root);

    expect((await stat(path.join(root, SERVER_OUT))).mtimeMs).toBe(before);
  });
});

describe('the default build list', () => {
  it('names expansion-ai and world', async () => {
    await expect(resolveModules(workspace)).resolves.toEqual([
      {
        id: 'expansion-ai',
        dir: 'modules/expansion-ai',
        external: false,
        server: false,
        web: false,
      },
      { id: 'world', dir: 'modules/world', external: false, server: true, web: true },
    ]);
  });
});

describe('listed modules', () => {
  it('resolves a module in either location with its parts, in list order', async () => {
    await manifest('modules/alpha', 'alpha');
    await put('modules/alpha/server/index.ts', '');
    await manifest('modules-external/beta-2', 'beta-2');
    await put('modules-external/beta-2/web/index.tsx', '');
    await list('beta-2', 'alpha');

    await expect(resolveModules(root)).resolves.toEqual([
      { id: 'beta-2', dir: 'modules-external/beta-2', external: true, server: false, web: true },
      { id: 'alpha', dir: 'modules/alpha', external: false, server: true, web: false },
    ]);
  });

  it('includes each part only in its own generated file', async () => {
    await manifest('modules/alpha', 'alpha');
    await put('modules/alpha/server/index.ts', '');
    await manifest('modules-external/beta', 'beta');
    await put('modules-external/beta/web/index.ts', '');
    await list('alpha', 'beta');

    await generate(root);
    const server = await read(SERVER_OUT);
    const web = await read(WEB_OUT);

    expect(server).toContain("'../../../modules/alpha/server'");
    expect(server).not.toContain('beta/web');
    expect(web).toContain("'../../../modules-external/beta/web'");
    expect(web).not.toContain('alpha/server');
    expect(await read(CSS_OUT)).toContain("@source '../../../../modules-external/beta/web';");
    expect(await read(CSS_OUT)).not.toContain('alpha');
  });

  it('types the web parts as ModuleWeb so a wrong export fails the type check', async () => {
    await manifest('modules/alpha', 'alpha');
    await list('alpha');

    await generate(root);

    const web = await read(WEB_OUT);
    expect(web).toContain("import type { ModuleWeb } from './core/modules/module-web';");
    expect(web).toContain('part?: ModuleWeb }[]');
    expect(await read(SERVER_OUT)).not.toContain('ModuleWeb');
  });

  it("type-checks module code with core's global declarations", async () => {
    await list();
    await generate(root);

    expect(JSON.parse(await read(TSCONFIG_OUT)).include).toEqual(
      expect.arrayContaining(['../apps/server/src/types/*.d.ts', '../apps/web/src/**/*.d.ts']),
    );
  });

  it('type-checks a listed external module', async () => {
    await manifest('modules-external/beta', 'beta');
    await list('beta');

    await generate(root);

    expect(JSON.parse(await read(TSCONFIG_OUT)).include).toContain(
      '../modules-external/beta/**/*.ts',
    );
  });

  it('drops a module from the generated files once it leaves the list', async () => {
    await manifest('modules/alpha', 'alpha');
    await list('alpha');
    await generate(root);
    await list();

    await generate(root);

    expect(await read(SERVER_OUT)).not.toContain('alpha');
  });
});

describe('unlisted modules', () => {
  it('have no effect, even when broken', async () => {
    await put('modules-external/broken/manifest.ts', 'this is not typescript {{{');
    await put('modules-external/broken/server/other.ts', '}{');
    await put('modules/half/web/other.ts', '}{');
    await list();

    await generate(root);

    for (const file of OUTPUTS) {
      expect(await read(file)).not.toMatch(/broken|half/);
    }
  });
});

describe('rejected lists', () => {
  it('rejects a missing list file', async () => {
    await expectFailure('build-list.json');
  });

  it.each([
    ['text that is not JSON', '["a",'],
    ['an object', '{"modules":[]}'],
    ['an array with a number', '[1]'],
  ])('rejects %s', async (_name, content) => {
    await put('modules/build-list.json', content);

    await expectFailure('build-list.json');
  });

  it.each(['..', '../alpha', 'a/b', 'a\\b', "a'b", 'a"b', 'Alpha', 'a_b', 'a.b', ''])(
    'rejects the malformed id %j and names it',
    async id => {
      await list(id);

      await expectFailure('build-list.json', 'invalid module id', `"${id}"`);
    },
  );

  it('rejects an id with no module folder', async () => {
    await list('ghost');

    await expectFailure('build-list.json', '"ghost"');
  });

  it('rejects a module folder without a manifest', async () => {
    await put('modules/alpha/web/index.ts', '');
    await list('alpha');

    await expectFailure('build-list.json', 'manifest.ts', '"alpha"');
  });

  it('rejects an id present in both locations', async () => {
    await manifest('modules/alpha', 'alpha');
    await manifest('modules-external/alpha', 'alpha');
    await list('alpha');

    await expectFailure('build-list.json', 'both', '"alpha"');
  });

  it('rejects a repeated id', async () => {
    await manifest('modules/alpha', 'alpha');
    await list('alpha', 'alpha');

    await expectFailure('build-list.json', 'repeated', '"alpha"');
  });

  it('rejects a manifest id that differs from the folder name and names both', async () => {
    await manifest('modules/alpha', 'omega');
    await list('alpha');

    await expectFailure('build-list.json', 'omega', 'alpha');
  });

  it('rejects a manifest that cannot be loaded', async () => {
    await put('modules/alpha/manifest.ts', 'export const manifest = {{{');
    await list('alpha');

    await expectFailure('build-list.json', 'alpha');
  });

  it.each(['server', 'web'])('rejects a %s folder without an index file', async part => {
    await manifest('modules/alpha', 'alpha');
    await put(`modules/alpha/${part}/other.ts`, '');
    await list('alpha');

    await expectFailure('build-list.json', `modules/alpha/${part}`);
  });
});

describe('AEGIS_MODULES_FILE', () => {
  beforeEach(async () => {
    await manifest('modules/alpha', 'alpha');
    await manifest('modules/beta', 'beta');
    await list('alpha');
    await put('lists/other.json', '["beta"]');
  });

  it.each([
    ['relative to the root', () => 'lists/other.json'],
    ['absolute', () => path.join(root, 'lists/other.json')],
  ])('replaces the default list when the path is %s', async (_name, value) => {
    vi.stubEnv('AEGIS_MODULES_FILE', value());

    const entries = await resolveModules(root);

    expect(entries.map(entry => entry.id)).toEqual(['beta']);
  });

  it.each(['lists/nope.json', ''])(
    'fails on %j and does not fall back to the default list',
    async value => {
      vi.stubEnv('AEGIS_MODULES_FILE', value);

      await expectFailure(path.resolve(root, value));
    },
  );
});

describe('command line', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

  it('writes the generated files and exits 0 for a valid list', async () => {
    await list();

    const result = run();

    expect(result.status).toBe(0);
    expect(OUTPUTS.every(file => existsSync(path.join(root, file)))).toBe(true);
  });

  it('exits non-zero with the file and value on stderr and writes nothing', async () => {
    await list('ghost');

    const result = run();

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('build-list.json');
    expect(result.stderr).toContain('"ghost"');
    expect(OUTPUTS.filter(file => existsSync(path.join(root, file)))).toEqual([]);
  });

  it('prints the module set hash with --hash', async () => {
    await list();

    const result = run('--hash');

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(hashModules(root));
  });
});

describe('module set hash', () => {
  beforeEach(async () => {
    await manifest('modules/alpha', 'alpha');
    await manifest('modules-external/beta', 'beta');
    await put('modules-external/beta/web/index.ts', 'export const v = 1;');
    await list('alpha', 'beta');
  });

  it('is stable for an unchanged module set', () => {
    expect(hashModules(root)).toBe(hashModules(root));
  });

  it.each([
    ['the list changes', () => list('alpha')],
    ['a listed external file changes', () => put('modules-external/beta/web/index.ts', 'v2')],
    ['a listed external file is added', () => put('modules-external/beta/web/new.ts', '')],
    ['a listed tracked file changes', () => manifest('modules/alpha', 'changed')],
  ])('changes when %s', async (_name, change) => {
    const before = hashModules(root);

    await change();

    expect(hashModules(root)).not.toBe(before);
  });

  describe('with a link and a dangling link inside a listed module', () => {
    // Both names sort before the files the cases change. A junction needs no elevation on Windows.
    beforeEach(async () => {
      await put('shared/inner.ts', 'v1');
      await put('modules/alpha/zz.ts', 'v1');
      symlinkSync(path.join(root, 'nowhere'), path.join(root, 'modules/alpha/a-gone'), 'junction');
      symlinkSync(path.join(root, 'shared'), path.join(root, 'modules/alpha/b-linked'), 'junction');
    });

    it.each([
      ['a file behind the link', 'shared/inner.ts'],
      ['a file that sorts after the links', 'modules/alpha/zz.ts'],
      ['a file of a later listed module', 'modules-external/beta/web/index.ts'],
    ])('changes when %s changes', async (_name, file) => {
      const before = hashModules(root);

      await put(file, 'v2');

      expect(hashModules(root)).not.toBe(before);
    });
  });

  it('changes when AEGIS_MODULES_FILE points to another list with the same content', async () => {
    const before = hashModules(root);
    await put('lists/same.json', '["alpha","beta"]');

    vi.stubEnv('AEGIS_MODULES_FILE', 'lists/same.json');

    expect(hashModules(root)).not.toBe(before);
  });

  it('ignores unlisted folders', async () => {
    const before = hashModules(root);

    await put('modules-external/gamma/manifest.ts', 'x');

    expect(hashModules(root)).toBe(before);
  });

  it('does not throw on a missing or malformed list', async () => {
    await put('modules/build-list.json', '{');
    expect(() => hashModules(root)).not.toThrow();

    vi.stubEnv('AEGIS_MODULES_FILE', 'nope.json');
    expect(() => hashModules(root)).not.toThrow();
  });
});
