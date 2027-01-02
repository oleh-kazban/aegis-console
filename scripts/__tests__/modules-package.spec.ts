import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  assertReplaceable,
  buildEnv,
  buildPackage,
  checkNodeModules,
  downloadVerified,
  packageDir,
  targetFor,
} from '../package';
import { checkNotices, checkVersion } from '../smoke-package';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const windows = process.platform === 'win32';
const TARGET = windows ? 'windows-x64' : 'linux-x64';

let root: string;

async function put(file: string, content = 'x'): Promise<void> {
  const full = path.join(root, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}
const at = (file: string) => path.join(root, file);
const has = (file: string) => existsSync(at(file));
const read = (file: string) => readFile(path.join(workspace, file), 'utf8');

async function serverDependencies(): Promise<string[]> {
  const manifest = JSON.parse(await read('apps/server/package.json')) as {
    dependencies: Record<string, string>;
  };
  return Object.keys(manifest.dependencies);
}

beforeEach(async () => {
  await mkdir(path.join(workspace, 'tmp'), { recursive: true });
  root = await mkdtemp(path.join(workspace, 'tmp', 'package-spec-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

describe('targetFor', () => {
  it.each([
    ['win32', 'windows-x64'],
    ['linux', 'linux-x64'],
  ])('builds %s x64 as %s', (platform, target) => {
    expect(targetFor(platform, 'x64')).toBe(target);
  });

  it.each([
    ['win32', 'arm64'],
    ['linux', 'arm'],
    ['linux', 'ia32'],
    ['darwin', 'x64'],
    ['freebsd', 'x64'],
  ])('refuses %s/%s', (platform, arch) => {
    expect(() => targetFor(platform, arch)).toThrow(`Unsupported host ${platform}/${arch}`);
  });
});

describe('packageDir', () => {
  it('names release/aegis-<version>-<host target>, outside dist', async () => {
    await put('package.json', '{"version":"9.8.7"}');

    expect(packageDir(root)).toBe(at(`release/aegis-9.8.7-${TARGET}`));
  });
});

describe('assertReplaceable', () => {
  it('allows an output folder that does not exist', async () => {
    await expect(assertReplaceable(at('out'))).resolves.toBeUndefined();
  });

  it('allows an empty manager-data', async () => {
    await mkdir(at('out/manager-data'), { recursive: true });

    await expect(assertReplaceable(at('out'))).resolves.toBeUndefined();
  });

  it('refuses a manager-data with content and deletes nothing', async () => {
    await put('out/manager-data/database/manager.sqlite', 'rows');

    await expect(assertReplaceable(at('out'))).rejects.toThrow('is not empty');

    await expect(readFile(at('out/manager-data/database/manager.sqlite'), 'utf8')).resolves.toBe(
      'rows',
    );
  });

  it('refuses a manager-data that holds only a hidden key file', async () => {
    await put('out/manager-data/.vault.key');

    await expect(assertReplaceable(at('out'))).rejects.toThrow('is not empty');
  });

  it('fails when manager-data cannot be listed', async () => {
    await put('out/manager-data', 'a file, not a folder');

    await expect(assertReplaceable(at('out'))).rejects.toThrow('ENOTDIR');
  });
});

describe('buildEnv', () => {
  const build = (env: NodeJS.ProcessEnv) => buildEnv(env, 'empty.json');

  it('forces the empty module list, production mode and no .env files', () => {
    const env = build({
      AEGIS_MODULES_FILE: 'modules-external/build-lists/full.json',
      NODE_ENV: 'development',
      NX_LOAD_DOT_ENV_FILES: 'true',
      PATH: 'kept',
    });

    expect(env).toEqual({
      AEGIS_MODULES_FILE: 'empty.json',
      NODE_ENV: 'production',
      NX_LOAD_DOT_ENV_FILES: 'false',
      PATH: 'kept',
    });
  });

  it('drops every VITE_ variable', () => {
    const env = build({ VITE_API_URL: 'https://dev.example.invalid', VITE_SECRET: 's' });

    expect(Object.keys(env).filter(name => name.startsWith('VITE_'))).toEqual([]);
  });

  it('uppercases the drive letter of an inherited Nx workspace root', () => {
    expect(build({ NX_WORKSPACE_ROOT_PATH: 'd:\\Aegis' }).NX_WORKSPACE_ROOT_PATH).toBe('D:\\Aegis');
  });

  it('leaves the environment it was given unchanged', () => {
    const given = { VITE_A: '1', NODE_ENV: 'development' };

    build(given);

    expect(given).toEqual({ VITE_A: '1', NODE_ENV: 'development' });
  });
});

describe('downloadVerified', () => {
  const BODY = 'node archive';
  const SHA = createHash('sha256').update(BODY).digest('hex');
  const URL_ = 'https://example.invalid/node.zip';
  const answering = (status: number) => async () => new Response(BODY, { status });

  it('writes the file when the checksum matches', async () => {
    const fetchImpl = vi.fn(answering(200));

    await downloadVerified(URL_, SHA, at('node.zip'), fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(URL_);
    await expect(readFile(at('node.zip'), 'utf8')).resolves.toBe(BODY);
  });

  it('refuses a checksum mismatch and writes nothing', async () => {
    const wrong = '0'.repeat(64);

    await expect(downloadVerified(URL_, wrong, at('node.zip'), answering(200))).rejects.toThrow(
      `Checksum mismatch for ${URL_}: expected ${wrong}, got ${SHA}`,
    );
    expect(has('node.zip')).toBe(false);
  });

  it.each([404, 500, 206])('refuses HTTP %i even when the body matches', async status => {
    await expect(downloadVerified(URL_, SHA, at('node.zip'), answering(status))).rejects.toThrow(
      `HTTP ${status}`,
    );
    expect(has('node.zip')).toBe(false);
  });

  it('names the URL and the reason of a network error', async () => {
    const offline = async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    };

    await expect(downloadVerified(URL_, SHA, at('node.zip'), offline)).rejects.toThrow(
      `Download failed: ${URL_}: getaddrinfo ENOTFOUND`,
    );
    expect(has('node.zip')).toBe(false);
  });
});

describe('checkNodeModules', () => {
  const ROOT_ONLY = ['react', 'vite', 'typescript'];
  const OS = windows ? 'win32' : 'linux';
  const PREBUILD = `modules/better-sqlite3/prebuilds/${OS}-x64.node`;
  const CONPTY = 'modules/node-pty/prebuilds/win32-x64/conpty.node';
  const check = (target: 'windows-x64' | 'linux-x64') =>
    checkNodeModules([at('modules')], target, ROOT_ONLY);

  async function install(target: 'windows-x64' | 'linux-x64'): Promise<void> {
    for (const name of await serverDependencies()) await put(`modules/${name}/package.json`, '{}');
    const platform = target === 'windows-x64' ? 'win32' : 'linux';
    await put(`modules/better-sqlite3/prebuilds/${platform}-x64.node`);
    if (target === 'windows-x64') {
      await put('modules/node-pty/package.json', '{}');
      await put(CONPTY);
    }
  }

  it.each(['windows-x64', 'linux-x64'] as const)('accepts a complete %s tree', async target => {
    await install(target);

    await expect(check(target)).resolves.toBeUndefined();
  });

  it('finds a dependency in a second folder', async () => {
    await install(TARGET);
    await rm(at('modules/zod'), { recursive: true });
    await put('server-modules/zod/package.json', '{}');

    await expect(
      checkNodeModules([at('modules'), at('server-modules')], TARGET, ROOT_ONLY),
    ).resolves.toBeUndefined();
  });

  it.each(['zod', 'fastify', '@fastify/static'])('fails without %s', async name => {
    await install(TARGET);
    await rm(at(`modules/${name}`), { recursive: true });

    await expect(check(TARGET)).rejects.toThrow(`Missing server dependencies: ${name}`);
  });

  it('fails on a package only the repository root lists', async () => {
    await install(TARGET);
    await put('modules/vite/package.json', '{}');

    await expect(check(TARGET)).rejects.toThrow('vite');
  });

  it('fails on a link into another folder', async () => {
    await install(TARGET);
    await put('store/pkg/package.json', '{}');
    await symlink(at('store/pkg'), at('modules/linked'), 'junction');

    await expect(check(TARGET)).rejects.toThrow('hold a link');
  });

  it.each(['modules/zod/caf\u00e9.js', 'modules/zod/\u00fcber/index.js', 'modules/zod/a\u007f.js'])(
    'fails on the non-ASCII name in %j, which Windows tar cannot pack',
    async file => {
      await install(TARGET);
      await put(file);

      await expect(check(TARGET)).rejects.toThrow('hold a non-ASCII name');
    },
  );

  it('accepts every printable ASCII character up to the last one, space and tilde', async () => {
    await install(TARGET);
    await put('modules/zod/a b~(1)[x]&%$.js');

    await expect(check(TARGET)).resolves.toBeUndefined();
  });

  it('looks at the names inside the folder, not at the path above it', async () => {
    await install(TARGET);
    await rename(at('modules'), at('caf\u00e9-modules'));

    await expect(
      checkNodeModules([at('caf\u00e9-modules')], TARGET, ROOT_ONLY),
    ).resolves.toBeUndefined();
  });

  it('fails without the better-sqlite3 prebuild of the target', async () => {
    await install(TARGET);
    await rm(at(PREBUILD));

    await expect(check(TARGET)).rejects.toThrow(`no ${OS}-x64 prebuild`);
  });

  it('fails a Windows package without the node-pty prebuild', async () => {
    await install('windows-x64');
    await rm(at(CONPTY));

    await expect(check('windows-x64')).rejects.toThrow('node-pty is missing');
  });

  it('fails a Linux package that holds node-pty', async () => {
    await install('linux-x64');
    await put('modules/node-pty/package.json', '{}');

    await expect(check('linux-x64')).rejects.toThrow('node-pty must not be');
  });
});

// Nx and pnpm are stubs and `fetch` is replaced: nothing is built, installed or downloaded.
describe('buildPackage with a Node download that does not match the pin', () => {
  const NX_STUB = `const fs = require('node:fs');
const env = process.env;
fs.writeFileSync('nx-record.json', JSON.stringify({
  list: fs.readFileSync(env.AEGIS_MODULES_FILE, 'utf8'),
  mode: env.NODE_ENV,
  dotEnv: env.NX_LOAD_DOT_ENV_FILES,
  vite: Object.keys(env).filter(name => name.startsWith('VITE_')),
}));
`;
  let out: string;

  beforeEach(async () => {
    const os_ = windows ? 'win32' : 'linux';
    const files = [
      ...(await serverDependencies()).map(name => `${name}/package.json`),
      `better-sqlite3/prebuilds/${os_}-x64.node`,
      ...(windows ? ['node-pty/package.json', 'node-pty/prebuilds/win32-x64/conpty.node'] : []),
    ];
    await put(
      'pnpm.mjs',
      `import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(at('pnpm-record.json'))}, JSON.stringify(args));
for (const file of ${JSON.stringify(files)}) {
  const full = path.join(args.at(-1), 'node_modules', file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, '{}');
}
`,
    );
    await put('package.json', '{"version":"1.2.3"}');
    await put('pnpm-workspace.yaml');
    await put('pnpm-lock.yaml');
    await put('apps/server/package.json', '{}');
    await mkdir(at('libs'));
    await put('modules/build-list.json', '[]');
    await put('node_modules/nx/dist/bin/nx.js', NX_STUB);
    out = `release/aegis-1.2.3-${TARGET}`;
    vi.stubEnv('AEGIS_MODULES_FILE', 'modules-external/build-lists/full.json');
    vi.stubEnv('VITE_DEV_ONLY', 'x');
    vi.stubEnv('npm_execpath', at('pnpm.mjs'));
    vi.stubGlobal('fetch', async () => new Response('not the pinned archive'));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails and leaves no package and no stage folder', async () => {
    await expect(buildPackage(root)).rejects.toThrow('Checksum mismatch');

    expect(has(out)).toBe(false);
    expect(has('release/.stage')).toBe(false);
  });

  it('keeps an earlier package as it was', async () => {
    await put(`${out}/app/server/main.js`, 'earlier');
    await mkdir(at(`${out}/manager-data`));

    await expect(buildPackage(root)).rejects.toThrow('Checksum mismatch');

    await expect(readFile(at(`${out}/app/server/main.js`), 'utf8')).resolves.toBe('earlier');
  });

  it('builds with the core module list only, whatever the developer machine sets', async () => {
    await expect(buildPackage(root)).rejects.toThrow('Checksum mismatch');

    expect(JSON.parse(await readFile(at('nx-record.json'), 'utf8'))).toEqual({
      list: '[]',
      mode: 'production',
      dotEnv: 'false',
      vite: [],
    });
  });

  it('installs production dependencies from the lockfile and runs no install script', async () => {
    await expect(buildPackage(root)).rejects.toThrow('Checksum mismatch');

    expect(JSON.parse(await readFile(at('pnpm-record.json'), 'utf8'))).toEqual(
      expect.arrayContaining([
        '--filter',
        'aegis-server',
        '--prod',
        '--frozen-lockfile',
        '--ignore-scripts',
      ]),
    );
  });

  it('stops before anything when the output holds data', async () => {
    await put(`${out}/manager-data/database/manager.sqlite`, 'rows');

    await expect(buildPackage(root)).rejects.toThrow('is not empty');

    expect(has(`${out}/manager-data/database/manager.sqlite`)).toBe(true);
    expect(has('nx-record.json')).toBe(false);
    expect(has('release/.stage')).toBe(false);
  });
});

describe('smoke check of the notices file', () => {
  const MESSAGE = 'The notices file THIRD-PARTY-NOTICES.txt is missing or empty.';

  it('accepts a notices file with content', async () => {
    await put('THIRD-PARTY-NOTICES.txt', 'Third-party notices');

    expect(() => checkNotices(root)).not.toThrow();
  });

  it('fails without the file', () => {
    expect(() => checkNotices(root)).toThrow(MESSAGE);
  });

  it.each(['', ' \n\n'])('fails on the file content %j', async content => {
    await put('THIRD-PARTY-NOTICES.txt', content);

    expect(() => checkNotices(root)).toThrow(MESSAGE);
  });
});

describe('smoke check of the health version', () => {
  it('accepts the version of package.json', () => {
    expect(() => checkVersion({ status: 'ok', version: '1.2.3' }, '1.2.3')).not.toThrow();
  });

  it.each([
    [{ version: '1.2.2' }, '1.2.2'],
    [{ version: 'v1.2.3' }, 'v1.2.3'],
    [{}, 'undefined'],
    [null, 'undefined'],
  ])('fails on the health answer %j and names both versions', (body, seen) => {
    expect(() => checkVersion(body, '1.2.3')).toThrow(
      `Health reports version ${seen}, package.json has 1.2.3.`,
    );
  });
});

describe('pinned Node runtime', () => {
  it('is one exact version of the .nvmrc major with a SHA-256 per platform', async () => {
    const pin = JSON.parse(await read('scripts/node-runtime.json')) as {
      version: string;
      sha256: Record<string, string>;
    };

    expect(pin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pin.version.split('.')[0]).toBe((await read('.nvmrc')).trim().replace(/^v/, ''));
    expect(pin.sha256).toEqual({
      'win-x64': expect.stringMatching(/^[0-9a-f]{64}$/),
      'linux-x64': expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });
});

describe('launcher sources', () => {
  it('keeps aegis.sh on LF with a POSIX sh shebang', async () => {
    const script = await read('scripts/launcher/aegis.sh');

    expect(script.startsWith('#!/bin/sh\n')).toBe(true);
    expect(script).not.toContain('\r');
  });

  it('keeps aegis.cmd on CRLF', async () => {
    expect(await read('scripts/launcher/aegis.cmd')).not.toMatch(/(?<!\r)\n/);
  });
});

// The launcher of this OS, in a package whose server is a stub that reports what it was given.
describe(`launcher (${windows ? 'aegis.cmd' : 'aegis.sh'})`, () => {
  const LAUNCHER = windows ? 'aegis.cmd' : 'aegis.sh';
  const NODE = windows ? 'bin/node.exe' : 'bin/node';
  const STUB = `console.log(JSON.stringify({
  execPath: process.execPath,
  pid: process.pid,
  cwd: process.cwd(),
  args: process.argv.slice(2),
  NODE_ENV: process.env.NODE_ENV,
  AEGIS_PACKAGE: process.env.AEGIS_PACKAGE,
  DSM_DATA_DIR: process.env.DSM_DATA_DIR,
  PORT: process.env.PORT ?? null,
  HOST: process.env.HOST ?? null,
}));
process.exit(7);
`;
  let base: string;
  let pkg: string;
  let elsewhere: string;

  beforeAll(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), 'aegis-launcher-'));
    pkg = path.join(base, 'aegis pkg (x86) & test');
    elsewhere = path.join(base, 'elsewhere');
    for (const dir of ['bin', 'app/server', 'app/web']) {
      await mkdir(path.join(pkg, dir), { recursive: true });
    }
    await mkdir(elsewhere);
    await copyFile(process.execPath, path.join(pkg, NODE));
    await copyFile(
      path.join(workspace, 'scripts/launcher', LAUNCHER),
      path.join(pkg, 'bin', LAUNCHER),
    );
    await chmod(path.join(pkg, NODE), 0o755);
    await chmod(path.join(pkg, 'bin', LAUNCHER), 0o755);
    await writeFile(path.join(pkg, 'app/package.json'), '{"type":"module"}');
    await writeFile(path.join(pkg, 'app/server/main.js'), STUB);
    await writeFile(path.join(pkg, 'app/web/index.html'), '<title>Aegis</title>');
  }, 60_000);

  afterAll(async () => {
    await rm(base, { recursive: true, force: true, maxRetries: 5 });
  });

  function launch(set: Record<string, string> = {}, args: string[] = []) {
    const inherited = Object.entries(process.env).filter(
      ([name]) => !/^(DSM_|NODE_|AEGIS_|PORT$|HOST$)/i.test(name),
    );
    const env = { ...Object.fromEntries(inherited), ...set };
    const launcher = path.join(pkg, 'bin', LAUNCHER);
    const options = { cwd: elsewhere, env, encoding: 'utf8', timeout: 20_000 } as const;
    const quoted = [launcher, ...args].map(word => `"${word}"`).join(' ');
    return windows
      ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${quoted}"`], {
          ...options,
          windowsVerbatimArguments: true,
        })
      : spawnSync(launcher, args, options);
  }

  function report(set: Record<string, string> = {}) {
    const result = launch(set);
    expect(result.status, result.stderr).toBe(7);
    return JSON.parse(result.stdout) as Record<string, string>;
  }

  it('runs the server with the bundled Node in production mode and returns its exit code', () => {
    const seen = report();

    expect(path.resolve(seen.execPath)).toBe(path.join(pkg, NODE));
    expect(seen).toMatchObject({ NODE_ENV: 'production', AEGIS_PACKAGE: '1', args: [] });
  });

  it('forwards its arguments unchanged and returns the exit code', () => {
    const args = ['reset-password', 'two words', '--help', 'a&b(c)'];

    const result = launch({}, args);

    expect(result.status, result.stderr).toBe(7);
    expect(JSON.parse(result.stdout)).toMatchObject({ args });
  });

  it('leaves the data folder to Node and does not change the working directory', async () => {
    const seen = report();

    expect(seen.DSM_DATA_DIR).toBeUndefined();
    expect(path.resolve(seen.cwd)).toBe(path.resolve(elsewhere));
    await expect(readdir(elsewhere)).resolves.toEqual([]);
  });

  it('passes the variables the operator sets', () => {
    const data = path.join(base, 'my data (1) & more');

    expect(report({ DSM_DATA_DIR: data, PORT: '8123', HOST: '127.0.0.1' })).toMatchObject({
      DSM_DATA_DIR: data,
      PORT: '8123',
      HOST: '127.0.0.1',
    });
  });

  it('overrides NODE_ENV', () => {
    expect(report({ NODE_ENV: 'development' }).NODE_ENV).toBe('production');
  });

  it.skipIf(windows)('replaces itself with Node, so its process id is the server', () => {
    const result = launch();

    expect((JSON.parse(result.stdout) as { pid: number }).pid).toBe(result.pid);
  });

  it.each([NODE, 'app/server/main.js', 'app/web/index.html'])(
    'exits 1 and names %s when it is missing',
    async file => {
      const full = path.join(pkg, file);
      await rename(full, `${full}.away`);
      try {
        const result = launch();

        expect(result.status).toBe(1);
        expect(result.stderr.replaceAll('\\', '/')).toContain(
          `Aegis package is incomplete: ${file} missing. Unpack or build the package again.`,
        );
        expect(result.stdout).toBe('');
      } finally {
        await rename(`${full}.away`, full);
      }
    },
  );
});

describe('the Windows service wrapper', () => {
  const definition = () => read('scripts/launcher/aegis-service.xml');

  it('pins WinSW 2.15.0 with a SHA-256 (NFR-1)', async () => {
    const pin = JSON.parse(await read('scripts/winsw.json')) as Record<string, string>;

    expect(pin.version).toBe('2.15.0');
    expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('runs the package as an automatic LocalSystem service (AC-1)', async () => {
    const xml = await definition();

    expect(xml).toContain('<id>Aegis</id>');
    expect(xml).toContain('<startmode>Automatic</startmode>');
    expect(xml).not.toContain('<serviceaccount');
    expect(xml).toContain('<env name="NODE_ENV" value="production"/>');
    expect(xml).toContain('<env name="AEGIS_PACKAGE" value="1"/>');
    expect(xml).toContain('<env name="AEGIS_SERVICE" value="1"/>');
  });

  it('stops Aegis before its children, waits 30 s, and restarts it after a crash (AC-7, AC-8)', async () => {
    const xml = await definition();

    expect(xml).toContain('<stopparentprocessfirst>true</stopparentprocessfirst>');
    expect(xml).toContain('<stoptimeout>30 sec</stoptimeout>');
    expect(xml).toContain('<onfailure action="restart" delay="10 sec"/>');
  });

  it('rotates the logs within 100 MB in total (NFR-3)', async () => {
    const xml = await definition();
    const number = (tag: string) => Number(new RegExp(`<${tag}>(\\d+)</${tag}>`).exec(xml)?.[1]);
    // Out and err, each the current file and the kept ones; the threshold is in KB.
    const total = 2 * (number('keepFiles') + 1) * number('sizeThreshold') * 1024;

    expect(xml).toContain('<log mode="roll-by-size">');
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(100 * 1024 * 1024);
  });
});
