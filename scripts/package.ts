// Builds the self-contained release package for the host OS (DSM-00271, DSM-00272).
// Usage: pnpm build:package
// Run by plain `node`: erasable TypeScript only, no path aliases.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, cp, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { clean } from './clean.ts';
import { writeNotices } from './notices.ts';
import { upperDrive } from './start.ts';

export type Target = 'windows-x64' | 'linux-x64';

type Manifest = {
  version: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

type NodeRuntime = { version: string; sha256: { 'win-x64': string; 'linux-x64': string } };

const repoRoot = upperDrive(path.resolve(import.meta.dirname, '..'));

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

export function targetFor(platform: string, arch: string): Target {
  if (arch === 'x64' && platform === 'win32') return 'windows-x64';
  if (arch === 'x64' && platform === 'linux') return 'linux-x64';
  throw new Error(
    `Unsupported host ${platform}/${arch}. A package builds on Windows or Linux x64.`,
  );
}

/** The package folder for this host. Not under `dist/`, which every build deletes. */
export function packageDir(root: string): string {
  const { version } = readJson<Manifest>(path.join(root, 'package.json'));
  return path.join(
    root,
    'release',
    `aegis-${version}-${targetFor(process.platform, process.arch)}`,
  );
}

/** Refuses to replace a package that holds data. Deletes nothing. */
export async function assertReplaceable(out: string): Promise<void> {
  const data = path.join(out, 'manager-data');
  const entries = await readdir(data).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  if (entries.length > 0) {
    throw new Error(
      `${data} is not empty. Move your data out of the package before you rebuild it.`,
    );
  }
}

/** The environment of the server and web build: core modules only, nothing from `.env*` files. */
export function buildEnv(env: NodeJS.ProcessEnv, emptyList: string): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('VITE_')),
  );
  // Set, not deleted: Nx would reload a missing value from `.env.local`.
  result.AEGIS_MODULES_FILE = emptyList;
  result.NODE_ENV = 'production';
  result.NX_LOAD_DOT_ENV_FILES = 'false';
  if (result.NX_WORKSPACE_ROOT_PATH !== undefined) {
    result.NX_WORKSPACE_ROOT_PATH = upperDrive(result.NX_WORKSPACE_ROOT_PATH);
  }
  return result;
}

export async function downloadVerified(
  url: string,
  sha256: string,
  file: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  let body: Buffer;
  try {
    const response = await fetchImpl(url);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    body = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Download failed: ${url}: ${reason}`, { cause: error });
  }
  const actual = createHash('sha256').update(body).digest('hex');
  if (actual !== sha256) {
    throw new Error(`Checksum mismatch for ${url}: expected ${sha256}, got ${actual}.`);
  }
  await writeFile(file, body);
}

/** Refuses a dependency entry that the package cannot hold. */
async function checkEntries(dirs: string[]): Promise<void> {
  for (const dir of dirs) {
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
      // A junction is reported as a symbolic link too.
      if (entry.isSymbolicLink()) {
        throw new Error(
          `Package dependencies hold a link: ${path.join(entry.parentPath, entry.name)}`,
        );
      }
      // Windows' tar crashes on such a name, both when it archives and when it extracts.
      if (/[^\x20-\x7e]/.test(entry.name)) {
        throw new Error(
          `Package dependencies hold a non-ASCII name: ${path.join(entry.parentPath, entry.name)}`,
        );
      }
    }
  }
}

export async function checkNodeModules(
  dirs: string[],
  target: Target,
  rootOnly: string[],
): Promise<void> {
  await checkEntries(dirs);
  const has = (file: string) => dirs.some(dir => existsSync(path.join(dir, file)));
  const server = readJson<Manifest>(path.join(repoRoot, 'apps/server/package.json'));
  const missing = Object.keys(server.dependencies ?? {}).filter(
    name => !has(`${name}/package.json`),
  );
  if (missing.length > 0) throw new Error(`Missing server dependencies: ${missing.join(', ')}`);
  const extra = rootOnly.filter(name => has(`${name}/package.json`));
  if (extra.length > 0) {
    throw new Error(`Packages the server does not list are included: ${extra.join(', ')}`);
  }
  const os = target === 'windows-x64' ? 'win32' : 'linux';
  if (!has(`better-sqlite3/prebuilds/${os}-x64.node`)) {
    throw new Error(`better-sqlite3 has no ${os}-x64 prebuild.`);
  }
  if (target === 'windows-x64' && !has('node-pty/prebuilds/win32-x64/conpty.node')) {
    throw new Error('node-pty is missing or has no win32-x64 prebuild.');
  }
  if (target === 'linux-x64' && has('node-pty/package.json')) {
    throw new Error('node-pty must not be in the Linux package.');
  }
}

export function run(command: string, args: string[], cwd: string, env = process.env): void {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} ${args.join(' ')} failed (${result.status}).`);
  }
}

/** Windows' own tar handles zip; the GNU tar that Git puts on PATH does not. */
export function tarCommand(): string {
  return process.platform === 'win32'
    ? path.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', 'tar.exe')
    : 'tar';
}

/** Installs the server's production dependencies from the lockfile into `<stage>/deploy`. */
async function installDependencies(root: string, stage: string, target: Target): Promise<string> {
  const pnpm = process.env.npm_execpath;
  if (!pnpm) throw new Error('pnpm was not found. Run `pnpm build:package`.');
  // A copy of the manifests only, so that the workspace's own node_modules stays as it is.
  const deps = path.join(stage, 'deps');
  const manifests = ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml'];
  for (const group of ['apps', 'libs']) {
    for (const name of await readdir(path.join(root, group))) {
      const file = `${group}/${name}/package.json`;
      if (existsSync(path.join(root, file))) manifests.push(file);
    }
  }
  for (const file of manifests) await cp(path.join(root, file), path.join(deps, file));

  const deploy = path.join(stage, 'deploy');
  const args = [
    '--filter',
    'aegis-server',
    'deploy',
    '--prod',
    '--frozen-lockfile',
    '--ignore-scripts',
    '--config.inject-workspace-packages=true',
    '--config.node-linker=hoisted',
    '--config.package-import-method=copy',
    ...(target === 'linux-x64' ? ['--no-optional'] : []),
    deploy,
  ];
  if (/\.[cm]?js$/.test(pnpm)) run(process.execPath, [pnpm, ...args], deps);
  else run(pnpm, args, deps);
  return path.join(deploy, 'node_modules');
}

/** Puts the pinned `node` and its LICENSE into `bin`. */
async function addNodeRuntime(stage: string, bin: string, target: Target): Promise<void> {
  const { version, sha256 } = readJson<NodeRuntime>(
    path.join(repoRoot, 'scripts/node-runtime.json'),
  );
  const windows = target === 'windows-x64';
  const platform = windows ? 'win-x64' : 'linux-x64';
  const name = `node-v${version}-${platform}`;
  const archive = `${name}.${windows ? 'zip' : 'tar.xz'}`;
  const dir = path.join(stage, 'node');
  await mkdir(dir);
  const file = path.join(dir, archive);
  console.log(`Downloading Node.js ${version} (${platform})`);
  await downloadVerified(`https://nodejs.org/dist/v${version}/${archive}`, sha256[platform], file);

  const executable = windows ? 'node.exe' : 'bin/node';
  run(tarCommand(), ['-xf', file, '-C', dir, `${name}/${executable}`, `${name}/LICENSE`], dir);

  const node = path.join(bin, path.basename(executable));
  await cp(path.join(dir, name, executable), node);
  await cp(path.join(dir, name, 'LICENSE'), path.join(bin, 'NODE-LICENSE'));
  if (!windows) await chmod(node, 0o755);
  const reported = execFileSync(node, ['--version'], { encoding: 'utf8' }).trim();
  if (reported !== `v${version}`) {
    throw new Error(`The bundled Node reports ${reported}, expected v${version}.`);
  }
}

/** Puts the pinned WinSW and its definition into `service` and returns the WinSW version. */
async function addServiceWrapper(pkg: string): Promise<string> {
  const { version, sha256 } = readJson<{ version: string; sha256: string }>(
    path.join(repoRoot, 'scripts/winsw.json'),
  );
  console.log(`Downloading WinSW ${version}`);
  const service = path.join(pkg, 'service');
  await mkdir(service);
  // WinSW reads the XML that has its own name.
  await downloadVerified(
    `https://github.com/winsw/winsw/releases/download/v${version}/WinSW.NET462.exe`,
    sha256,
    path.join(service, 'aegis-service.exe'),
  );
  const definition = 'aegis-service.xml';
  await cp(path.join(repoRoot, 'scripts/launcher', definition), path.join(service, definition));
  return version;
}

async function assemble(root: string, stage: string, target: Target): Promise<string> {
  const emptyList = path.join(stage, 'no-modules.json');
  await writeFile(emptyList, '[]');
  const env = buildEnv(process.env, emptyList);
  process.env.AEGIS_MODULES_FILE = emptyList;
  await clean(root);
  const nx = path.join(root, 'node_modules/nx/dist/bin/nx.js');
  run(
    process.execPath,
    [nx, 'run-many', '-t', 'build', '-p', 'server', 'web', '--skip-nx-cache'],
    root,
    env,
  );

  const installed = await installDependencies(root, stage, target);
  const pkg = path.join(stage, 'pkg');
  const bin = path.join(pkg, 'bin');
  const app = path.join(pkg, 'app');
  await mkdir(bin, { recursive: true });
  await mkdir(path.join(pkg, 'manager-data'));

  const modules = path.join(app, 'node_modules');
  // Dot entries are pnpm's own (`.bin`, `.pnpm`, `.modules.yaml`) and hold build paths.
  // Upstream tests that the published package ships, with a non-ASCII folder name.
  const skipped = path.join(installed, '@fastify/send/test');
  await cp(installed, modules, {
    recursive: true,
    filter: source =>
      source === installed || (source !== skipped && !path.basename(source).startsWith('.')),
  });
  const manifest = readJson<Manifest>(path.join(root, 'package.json'));
  const server = readJson<Manifest>(path.join(root, 'apps/server/package.json'));
  const listed = { ...server.dependencies, ...server.optionalDependencies };
  const rootOnly = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter(
    name => !(name in listed),
  );
  await checkNodeModules([modules], target, rootOnly);

  await addNodeRuntime(stage, bin, target);
  const winswVersion = target === 'windows-x64' ? await addServiceWrapper(pkg) : undefined;
  const launcher = target === 'windows-x64' ? 'aegis.cmd' : 'aegis.sh';
  await cp(path.join(root, 'scripts/launcher', launcher), path.join(bin, launcher));
  if (target === 'linux-x64') await chmod(path.join(bin, launcher), 0o755);
  // `type: module` is required: the server bundle is ESM.
  const appManifest = { name: 'aegis', version: manifest.version, private: true, type: 'module' };
  await writeFile(path.join(app, 'package.json'), `${JSON.stringify(appManifest, null, 2)}\n`);
  await cp(path.join(root, 'dist/apps/server/main.js'), path.join(app, 'server/main.js'));
  await cp(path.join(root, 'dist/apps/web'), path.join(app, 'web'), { recursive: true });
  await cp(path.join(root, 'LICENSE'), path.join(pkg, 'LICENSE'));
  // Outside `app/`, so an updater that replaces `app/` keeps its trust anchor.
  await cp(path.join(root, 'scripts/release-key.pub'), path.join(pkg, 'release-key.pub'));
  const node = readJson<NodeRuntime>(path.join(repoRoot, 'scripts/node-runtime.json'));
  await writeNotices({
    root,
    pkg,
    version: manifest.version,
    nodeVersion: node.version,
    winswVersion,
  });
  return pkg;
}

export async function buildPackage(root: string): Promise<string> {
  const target = targetFor(process.platform, process.arch);
  const out = packageDir(root);
  await assertReplaceable(out);
  const stage = path.join(root, 'release/.stage');
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  try {
    const pkg = await assemble(root, stage, target);
    // Again: the build takes minutes.
    await assertReplaceable(out);
    await rm(out, { recursive: true, force: true });
    await rename(pkg, out);
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 5 });
  }
  return out;
}

if (import.meta.main) {
  try {
    console.log(`Package built: ${await buildPackage(repoRoot)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
