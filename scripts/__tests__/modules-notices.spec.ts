import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BUILD_EMITTED, bundledPackagesPlugin, packageDirOf, writeNotices } from '../notices';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const NOTICES = 'pkg/THIRD-PARTY-NOTICES.txt';

let root: string;

const at = (file: string) => path.join(root, file);

async function put(file: string, content = 'x'): Promise<void> {
  await mkdir(path.dirname(at(file)), { recursive: true });
  await writeFile(at(file), content);
}

async function addPackage(
  dir: string,
  name: string,
  version: string,
  files: Record<string, string> = { LICENSE: `License text of ${name} ${version}` },
): Promise<void> {
  await put(`${dir}/package.json`, JSON.stringify({ name, version, license: 'MIT' }));
  for (const [file, content] of Object.entries(files)) await put(`${dir}/${file}`, content);
}

/** A package of the server tree. */
const installed = (name: string, version = '1.0.0', files?: Record<string, string>) =>
  addPackage(`pkg/app/node_modules/${name}`, name, version, files);

async function webList(...dirs: string[]): Promise<void> {
  await put('dist/apps/web-packages.json', JSON.stringify(dirs.map(at)));
}

const write = () => writeNotices({ root, pkg: at('pkg'), version: '9.8.7', nodeVersion: '24.1.0' });

async function notices(): Promise<string> {
  await write();
  return readFile(at(NOTICES), 'utf8');
}

const blocks = (text: string) =>
  text
    .trimEnd()
    .split(/\n\n={80}\n\n/)
    .slice(1);
const titles = (text: string) => blocks(text).map(block => block.split('\n')[0]);
const blockOf = (text: string, title: string) =>
  blocks(text).find(block => block.startsWith(`${title}\n`)) ?? `no block "${title}"`;

/** A workspace with what every package build has: the build tools and an empty web list. */
async function fixture(): Promise<void> {
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  root = await mkdtemp(path.join(workspace, 'tmp', 'notices-spec-'));
  for (const name of BUILD_EMITTED) {
    if (name === 'vite' || name === 'rolldown') continue;
    await addPackage(`node_modules/${name}`, name, '1.0.0');
  }
  // As pnpm lays it out: `vite` is a link, `rolldown` sits beside its real folder only.
  await addPackage('store/node_modules/vite', 'vite', '1.0.0');
  await addPackage('store/node_modules/rolldown', 'rolldown', '1.0.0');
  await symlink(at('store/node_modules/vite'), at('node_modules/vite'), 'junction');
  await mkdir(at('pkg/app/node_modules'), { recursive: true });
  await webList();
}

beforeEach(fixture);

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('packageDirOf', () => {
  it.each([
    ['/r/node_modules/react/index.js', '/r/node_modules/react'],
    ['/r/node_modules/@scope/name/dist/a.js', '/r/node_modules/@scope/name'],
    [
      '/r/node_modules/.pnpm/zod@4.0.0/node_modules/zod/v4/index.js',
      '/r/node_modules/.pnpm/zod@4.0.0/node_modules/zod',
    ],
    ['D:\\a b\\node_modules\\react\\index.js', 'D:/a b/node_modules/react'],
    ['/r/node_modules/react/index.js?commonjs-module', '/r/node_modules/react'],
  ])('finds the package folder of %s', (id, folder) => {
    expect(packageDirOf(id)).toBe(folder);
  });

  it.each(['/r/apps/web/src/main.tsx', '\0/r/node_modules/react/index.js', 'vite/preload-helper'])(
    'has no package folder for %j',
    id => {
      expect(packageDirOf(id)).toBeUndefined();
    },
  );
});

describe('bundledPackagesPlugin', () => {
  it('writes the sorted package folders of all chunks once each, and ignores assets', async () => {
    const file = at('out/nested/list.json');
    const hook = bundledPackagesPlugin(file).generateBundle as (
      options: unknown,
      bundle: unknown,
    ) => Promise<void>;

    await hook(
      {},
      {
        'a.js': {
          type: 'chunk',
          moduleIds: ['/r/node_modules/zod/a.js', '/r/node_modules/react/index.js', '/r/src/a.ts'],
        },
        'b.js': { type: 'chunk', moduleIds: ['/r/node_modules/zod/b.js'] },
        'c.css': { type: 'asset' },
      },
    );

    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual([
      '/r/node_modules/react',
      '/r/node_modules/zod',
    ]);
  });
});

describe('writeNotices: what a block holds', () => {
  it('names the version of Aegis in the header', async () => {
    expect((await notices()).startsWith('Third-party notices for Aegis 9.8.7\n')).toBe(true);
  });

  it('gives name, version, license id and the full license text', async () => {
    await installed('alpha', '2.3.4', { LICENSE: 'Copyright (c) Someone\n\nAll the terms.\n' });

    expect(blockOf(await notices(), 'alpha 2.3.4')).toBe(
      'alpha 2.3.4\nLicense: MIT\n\nCopyright (c) Someone\n\nAll the terms.',
    );
  });

  it('includes every license and NOTICE file of a package', async () => {
    await installed('alpha', '1.0.0', {
      'LICENSE-APACHE': 'apache terms',
      'license-mit.md': 'mit terms',
      NOTICE: 'notice words',
      COPYING: 'copying terms',
    });

    const block = blockOf(await notices(), 'alpha 1.0.0');

    for (const text of ['apache terms', 'mit terms', 'notice words', 'copying terms']) {
      expect(block).toContain(text);
    }
  });

  it('does not take a source file or a folder for a license text', async () => {
    await installed('alpha', '1.0.0', {
      LICENSE: 'real terms',
      'license.js': 'module.exports = 1',
      'license.json': '{"not":"terms"}',
      'notice.d.ts': 'export {}',
      'licence.d/readme': 'inside a folder',
    });

    expect(blockOf(await notices(), 'alpha 1.0.0')).toBe('alpha 1.0.0\nLicense: MIT\n\nreal terms');
  });

  it('writes LF line ends and drops a byte order mark', async () => {
    await installed('alpha', '1.0.0', { LICENSE: '\uFEFFline one\r\nline two\rline three\r\n' });

    const text = await notices();

    expect(text).not.toMatch(/[\r\uFEFF]/);
    expect(blockOf(text, 'alpha 1.0.0')).toContain('line one\nline two\nline three');
  });

  it('keeps the text of a package whose manifest names no license', async () => {
    await installed('alpha', '1.0.0', { LICENSE: 'terms' });
    await put('pkg/app/node_modules/alpha/package.json', '{"name":"alpha","version":"1.0.0"}');

    expect(blockOf(await notices(), 'alpha 1.0.0')).toBe(
      'alpha 1.0.0\nLicense: see text below\n\nterms',
    );
  });
});

describe('writeNotices: what is covered', () => {
  it('lists direct, scoped and nested server packages, and skips dot folders', async () => {
    await installed('direct');
    await installed('@scope/name');
    await addPackage('pkg/app/node_modules/direct/node_modules/nested', 'nested', '3.0.0');
    await addPackage('pkg/app/node_modules/@scope/name/node_modules/@deep/er', '@deep/er', '1.0.0');
    await installed('.pnpm');

    const listed = titles(await notices());

    expect(listed).toEqual(
      expect.arrayContaining([
        'direct 1.0.0',
        '@scope/name 1.0.0',
        'nested 3.0.0',
        '@deep/er 1.0.0',
      ]),
    );
    expect(listed).not.toContain('.pnpm 1.0.0');
  });

  it('lists the packages of the web bundle and the code the build emits', async () => {
    await addPackage('node_modules/react', 'react', '19.0.0');
    await webList('node_modules/react');

    const listed = titles(await notices());

    expect(listed).toContain('react 19.0.0');
    expect(listed).toEqual(expect.arrayContaining(BUILD_EMITTED.map(name => `${name} 1.0.0`)));
  });

  it('names the fonts, Tailwind and the build tools among the emitted code', () => {
    expect(BUILD_EMITTED).toEqual(
      expect.arrayContaining([
        'tailwindcss',
        '@fontsource/inter',
        '@fontsource/ibm-plex-mono',
        'vite',
        'rolldown',
        'esbuild',
      ]),
    );
  });

  it('does not list a package that is only installed for building or testing', async () => {
    await addPackage('node_modules/vitest', 'vitest', '4.0.0');
    await addPackage('node_modules/eslint', 'eslint', '9.0.0');

    const text = await notices();

    expect(text).not.toContain('vitest');
    expect(text).not.toContain('eslint');
  });

  it('points to bin/NODE-LICENSE for the bundled Node.js', async () => {
    expect(blockOf(await notices(), 'Node.js 24.1.0')).toContain('bin/NODE-LICENSE');
  });

  it('lists a package that the server and the web app share once', async () => {
    await installed('zod', '4.0.0');
    await addPackage('node_modules/zod', 'zod', '4.0.0');
    await webList('node_modules/zod');

    expect(titles(await notices()).filter(title => title === 'zod 4.0.0')).toHaveLength(1);
  });

  it('lists two versions of one package separately', async () => {
    await installed('zod', '4.0.0');
    await addPackage('node_modules/zod', 'zod', '3.0.0');
    await webList('node_modules/zod');

    expect(titles(await notices())).toEqual(expect.arrayContaining(['zod 3.0.0', 'zod 4.0.0']));
  });
});

describe('writeNotices: code shipped inside another package', () => {
  const PTY = 'pkg/app/node_modules/node-pty';
  const SQLITE = 'pkg/app/node_modules/better-sqlite3';

  async function nodePty(): Promise<void> {
    await installed('node-pty', '1.2.0');
    await put(`${PTY}/deps/winpty/LICENSE`, 'winpty terms');
    await put(`${PTY}/deps/winpty/VERSION.txt`, '0.4.4-dev\n');
    await put(`${PTY}/third_party/conpty/1.23.45/win10-x64/conpty.dll`);
    await put('scripts/licenses/conpty.txt', 'conpty terms');
  }

  async function betterSqlite(header = '#define SQLITE_VERSION        "3.50.1"\n'): Promise<void> {
    await installed('better-sqlite3', '12.0.0');
    await put(`${SQLITE}/deps/sqlite3/sqlite3.h`, header);
    await put('scripts/licenses/sqlite.txt', 'sqlite dedication');
  }

  it('lists winpty and ConPTY inside node-pty, with their versions and texts', async () => {
    await nodePty();

    const text = await notices();

    expect(blockOf(text, 'winpty 0.4.4-dev')).toBe(
      'winpty 0.4.4-dev\nLicense: MIT\nShipped inside node-pty 1.2.0\n\nwinpty terms',
    );
    expect(blockOf(text, 'ConPTY 1.23.45')).toBe(
      'ConPTY 1.23.45\nLicense: MIT\nShipped inside node-pty 1.2.0\n\nconpty terms',
    );
  });

  it('lists SQLite inside better-sqlite3, with the version of its header', async () => {
    await betterSqlite();

    expect(blockOf(await notices(), 'SQLite 3.50.1')).toBe(
      'SQLite 3.50.1\nLicense: Public domain\nShipped inside better-sqlite3 12.0.0\n\nsqlite dedication',
    );
  });

  it('lists no node-pty, winpty or ConPTY for a package without node-pty', async () => {
    await betterSqlite();

    expect(await notices()).not.toMatch(/node-pty|winpty|conpty/i);
  });

  it('fails without the winpty license and names its folder', async () => {
    await nodePty();
    await rm(at(`${PTY}/deps/winpty/LICENSE`));

    await expect(write()).rejects.toThrow('winpty');
    expect(existsSync(at(NOTICES))).toBe(false);
  });

  it('fails on an empty ConPTY folder and names it', async () => {
    await nodePty();
    await rm(at(`${PTY}/third_party/conpty/1.23.45`), { recursive: true });

    await expect(write()).rejects.toThrow('conpty');
    expect(existsSync(at(NOTICES))).toBe(false);
  });

  it('fails when the SQLite header names no version', async () => {
    await betterSqlite('/* no version */');

    await expect(write()).rejects.toThrow('sqlite3.h');
    expect(existsSync(at(NOTICES))).toBe(false);
  });
});

describe('writeNotices: a component without a license text', () => {
  it('names every such component and version, and writes no file', async () => {
    await installed('alpha', '1.0.0', {});
    await installed('@scope/beta', '2.0.0', {});
    await installed('fine');

    const failure = await write().then(
      () => 'no error',
      (error: Error) => error.message,
    );

    expect(failure).toContain('alpha@1.0.0');
    expect(failure).toContain('@scope/beta@2.0.0');
    expect(failure).toContain('scripts/licenses/@scope__beta.txt');
    expect(failure).not.toContain('fine@');
    expect(existsSync(at(NOTICES))).toBe(false);
  });

  it('fails for a web bundle package too', async () => {
    await addPackage('node_modules/bare', 'bare', '1.0.0', {});
    await webList('node_modules/bare');

    await expect(write()).rejects.toThrow('bare@1.0.0');
  });

  it('does not accept a NOTICE file alone', async () => {
    await installed('alpha', '1.0.0', { NOTICE: 'notice words' });

    await expect(write()).rejects.toThrow('alpha@1.0.0');
  });

  it('leaves an earlier notices file as it was', async () => {
    await put(NOTICES, 'earlier');
    await installed('alpha', '1.0.0', {});

    await expect(write()).rejects.toThrow('alpha@1.0.0');

    await expect(readFile(at(NOTICES), 'utf8')).resolves.toBe('earlier');
  });

  it('takes the text the repository supplies, keeping a shipped NOTICE', async () => {
    await installed('@scope/beta', '2.0.0', { NOTICE: 'notice words' });
    await put('scripts/licenses/@scope__beta.txt', 'supplied terms');

    const block = blockOf(await notices(), '@scope/beta 2.0.0');

    expect(block).toContain('supplied terms');
    expect(block).toContain('notice words');
  });

  it('prefers the license file of the package over a supplied text', async () => {
    await installed('alpha', '1.0.0', { LICENSE: 'own terms' });
    await put('scripts/licenses/alpha.txt', 'supplied terms');

    const text = await notices();

    expect(text).toContain('own terms');
    expect(text).not.toContain('supplied terms');
  });

  it('fails without the web package list and names it', async () => {
    await rm(at('dist/apps/web-packages.json'));

    await expect(write()).rejects.toThrow('web-packages.json');
    expect(existsSync(at(NOTICES))).toBe(false);
  });
});

describe('the license texts the repository supplies', () => {
  it('lets a build with drizzle-orm and abstract-logging succeed with their texts', async () => {
    await cp(path.join(workspace, 'scripts/licenses'), at('scripts/licenses'), { recursive: true });
    await installed('drizzle-orm', '1.0.0', {});
    await installed('abstract-logging', '2.0.1', {});

    const text = await notices();

    expect(blockOf(text, 'drizzle-orm 1.0.0')).toMatch(/Apache License\s+Version 2\.0/);
    expect(blockOf(text, 'abstract-logging 2.0.1')).toContain('James Sumners');
    expect(blockOf(text, 'abstract-logging 2.0.1')).toContain('Permission is hereby granted');
  });

  it('holds the SQLite dedication and the Microsoft license of ConPTY', async () => {
    const read = (file: string) => readFile(path.join(workspace, 'scripts/licenses', file), 'utf8');

    expect(await read('sqlite.txt')).toContain('public domain');
    expect(await read('conpty.txt')).toContain('Microsoft Corporation');
  });
});

describe('writeNotices: the same input gives the same file', () => {
  async function build(order: string[]): Promise<string> {
    for (const name of ['beta', 'Zed', 'alpha']) await installed(name);
    await addPackage('pkg/app/node_modules/alpha/node_modules/beta', 'beta', '0.9.0');
    for (const name of order) await addPackage(`node_modules/${name}`, name, '1.0.0');
    await webList(...order.map(name => `node_modules/${name}`));
    return notices();
  }

  it('orders blocks by name then version, by code units', async () => {
    await installed('beta', '2.0.0');
    await addPackage('node_modules/beta', 'beta', '1.0.0');
    await installed('Zed');
    await installed('alpha');
    await webList('node_modules/beta');

    const listed = titles(await notices()).filter(title => /^(Zed|alpha|beta) /.test(title));

    expect(listed).toEqual(['Zed 1.0.0', 'alpha 1.0.0', 'beta 1.0.0', 'beta 2.0.0']);
  });

  it('is identical for another build folder and another web list order, without paths', async () => {
    const first = await build(['one', 'two']);
    const firstRoot = root;
    await rm(firstRoot, { recursive: true, force: true });
    await fixture();

    const second = await build(['two', 'one']);

    expect(second).toBe(first);
    expect(first).not.toContain(path.basename(firstRoot));
    expect(await readdir(at('pkg'))).toContain('THIRD-PARTY-NOTICES.txt');
  });
});

// A CSS `@import` never shows up as a module id of the web bundle.
describe('CSS imports of packages', () => {
  it('are all named in BUILD_EMITTED', async () => {
    const imported = new Set<string>();
    for (const folder of ['apps/web/src', 'libs/ui/src']) {
      const files = await readdir(path.join(workspace, folder), { recursive: true });
      for (const file of files.filter(name => name.endsWith('.css'))) {
        const css = await readFile(path.join(workspace, folder, file), 'utf8');
        for (const [, target] of css.matchAll(/@import\s+['"]([^'"./][^'"]*)['"]/g)) {
          const [first, second] = target.split('/');
          imported.add(first.startsWith('@') ? `${first}/${second}` : first);
        }
      }
    }

    expect(imported.size).toBeGreaterThan(0);
    expect([...imported].filter(name => !BUILD_EMITTED.includes(name))).toEqual([]);
  });
});

describe('writeNotices: WinSW in the Windows package (DSM-00273 NFR-2)', () => {
  const windows = () =>
    writeNotices({
      root,
      pkg: at('pkg'),
      version: '9.8.7',
      nodeVersion: '24.1.0',
      winswVersion: '2.15.0',
    });

  it('lists WinSW with its version and the MIT text of the repository', async () => {
    const text = await readFile(path.join(workspace, 'scripts/licenses/winsw.txt'), 'utf8');
    await put('scripts/licenses/winsw.txt', text);

    await windows();

    const block = blockOf(await readFile(at(NOTICES), 'utf8'), 'WinSW 2.15.0');
    expect(block).toContain('MIT');
    expect(block).toContain('Permission is hereby granted, free of charge');
  });

  it('fails the build without the license text', async () => {
    await expect(windows()).rejects.toThrow('winsw.txt');

    expect(existsSync(at(NOTICES))).toBe(false);
  });

  it('lists no WinSW in another package', async () => {
    expect(await notices()).not.toContain('WinSW');
  });
});
