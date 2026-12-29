// `aegis service install|uninstall` on Windows (DSM-00273). The service runs as LocalSystem, so
// the folders it runs from and keeps data in must be closed to everyone else.
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';

import { nodeProcessSystem, windowsSystemTools } from '@aegis/platform';

import {
  CONFIG_FILE_NAME,
  CONFIG_KEYS,
  packageEnv,
  PATH_KEYS,
  readConfigFile,
} from '../../config/config-file';
import { type EnvConfig, loadEnv } from '../../config/env';

export interface ServiceDeps {
  root: string;
  /** The environment of the shell, without the config file. */
  env: Record<string, string | undefined>;
  run: (
    command: string,
    args: readonly string[],
  ) => Promise<{ code: number | null; stdout: string }>;
  out: (line: string) => void;
  err: (line: string) => void;
  portFree: (host: string, port: number) => Promise<boolean>;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

/** Long: rewriting the rights of a large SteamCMD tree takes minutes. */
const COMMAND_TIMEOUT_MS = 30 * 60_000;

/** The dependencies that are the machine itself. */
export function hostServiceDeps(): Pick<
  ServiceDeps,
  'run' | 'portFree' | 'fetch' | 'sleep' | 'now'
> {
  return {
    run: async (command, args) => {
      const { code, stdout } = await nodeProcessSystem.execFile(command, args, COMMAND_TIMEOUT_MS);
      return { code, stdout };
    },
    portFree: (host, port) =>
      new Promise(resolve => {
        const probe = createServer();
        probe.once('error', () => resolve(false));
        probe.listen(port, host, () => probe.close(() => resolve(true)));
      }),
    fetch,
    sleep: nodeProcessSystem.sleep,
    now: nodeProcessSystem.now,
  };
}

type Outcome = 0 | 1;

const HEALTH_TIMEOUT_MS = 60_000;
const ADMINISTRATORS = '*S-1-5-32-544';
const SYSTEM = '*S-1-5-18';
const QUERY_SCRIPT =
  "[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-CimInstance Win32_Service -Filter 'Name=''Aegis''').PathName";

const serviceExe = (root: string) => path.join(root, 'service', 'aegis-service.exe');

const system32 = (name: string) =>
  path.win32.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', name);

async function isElevated(deps: ServiceDeps): Promise<boolean> {
  // `fltmc` succeeds for an elevated caller only.
  const { code } = await deps.run(system32('fltmc.exe'), []);
  if (code !== 0) deps.err('Run this command from an administrator shell.');
  return code === 0;
}

/** The command line of the installed service; empty when there is none. */
async function installedService(deps: ServiceDeps): Promise<string> {
  const { code, stdout } = await deps.run(windowsSystemTools().powershell, [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    QUERY_SCRIPT,
  ]);
  if (code !== 0) {
    throw new Error(`Could not query Windows services (exit code ${code ?? 'none'}).`);
  }
  return stdout.trim();
}

/** Settings of the shell that the service would not see. */
function shellOnlySettings(deps: ServiceDeps): string[] {
  const file = readConfigFile(deps.root);
  const shell = Object.entries(deps.env);
  return CONFIG_KEYS.filter(key => {
    const value = shell.find(([name]) => name.toUpperCase() === key)?.[1]?.trim();
    if (!value) return false;
    return (PATH_KEYS.has(key) ? path.resolve(value) : value) !== file[key];
  });
}

/** Whether `child` is `parent` or inside it. */
function holds(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * The first link in the folder, itself included: `icacls /T` follows junctions and would rewrite
 * the rights of their targets. Its own walk, because `readdir` with `recursive` follows them too.
 */
async function findLink(folder: string): Promise<string | undefined> {
  if ((await lstat(folder)).isSymbolicLink()) return folder;
  const stack = [folder];
  for (let dir = stack.pop(); dir !== undefined; dir = stack.pop()) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) return file;
      if (entry.isDirectory()) stack.push(file);
    }
  }
  return undefined;
}

/** Refuses, with a message, when a folder holds a link. */
async function holdsNoLink(deps: ServiceDeps, folders: string[]): Promise<boolean> {
  for (const folder of folders) {
    const link = await findLink(folder);
    if (link) {
      deps.err(`${link} is a link. Remove it or move it out of this folder.`);
      return false;
    }
  }
  return true;
}

async function icacls(deps: ServiceDeps, folder: string, commands: string[][]): Promise<boolean> {
  for (const args of commands) {
    const { code } = await deps.run(system32('icacls.exe'), args);
    if (code !== 0) {
      deps.err(`Could not protect ${folder} (icacls exit code ${code ?? 'none'}).`);
      return false;
    }
  }
  return true;
}

/** Owner Administrators, access for Administrators and SYSTEM only, on every item. */
async function protect(deps: ServiceDeps, folders: string[]): Promise<boolean> {
  // All folders are checked before the first one is changed.
  if (!(await holdsNoLink(deps, folders))) return false;
  deps.out('Setting folder rights…');
  // The folders themselves first: it stops other users from adding a link before `/T` runs.
  for (const folder of folders) {
    const closed = await icacls(deps, folder, [
      [folder, '/setowner', ADMINISTRATORS, '/Q'],
      [folder, '/reset', '/Q'],
      [folder, '/inheritance:r', '/grant:r', `${ADMINISTRATORS}:(OI)(CI)F`, `${SYSTEM}:(OI)(CI)F`],
    ]);
    if (!closed) return false;
  }
  // Again: a link may have been added before the folders were closed.
  if (!(await holdsNoLink(deps, folders))) return false;
  // Never `/C`: with it `icacls` exits 0 although items failed.
  for (const folder of folders) {
    const done = await icacls(deps, folder, [
      [folder, '/setowner', ADMINISTRATORS, '/T', '/Q'],
      [path.join(folder, '*'), '/reset', '/T', '/Q'],
    ]);
    if (!done) return false;
  }
  return true;
}

async function answers(deps: ServiceDeps, config: EnvConfig): Promise<boolean> {
  const host = ['0.0.0.0', '::'].includes(config.HOST) ? '127.0.0.1' : config.HOST;
  const address = host.includes(':') ? `[${host}]` : host;
  const url = `http://${address}:${config.PORT}/api/v1/health`;
  const deadline = deps.now() + HEALTH_TIMEOUT_MS;
  for (let left = HEALTH_TIMEOUT_MS; left > 0; left = deadline - deps.now()) {
    try {
      const signal = AbortSignal.timeout(Math.min(left, 5_000));
      if ((await deps.fetch(url, { signal })).ok) return true;
    } catch {
      // Not listening yet.
    }
    await deps.sleep(1_000);
  }
  return false;
}

async function start(deps: ServiceDeps, config: EnvConfig, logDir: string): Promise<boolean> {
  if (!(await deps.portFree(config.HOST, config.PORT))) {
    deps.err(`Aegis is installed but not running: port ${config.PORT} is in use.`);
    deps.err(`Logs: ${logDir}`);
    return false;
  }
  const exe = serviceExe(deps.root);
  if ((await deps.run(exe, ['start'])).code === 0 && (await answers(deps, config))) return true;
  // Ends the restart loop of a service that cannot run.
  await deps.run(exe, ['stopwait']);
  deps.err(`Aegis is installed but not running. See ${logDir}`);
  return false;
}

async function install(deps: ServiceDeps): Promise<Outcome> {
  const { root, out, err } = deps;
  if (!(await isElevated(deps))) return 1;
  const installed = await installedService(deps);
  if (installed) {
    err(`Aegis is already installed: ${installed}. Nothing was changed.`);
    return 1;
  }
  const exe = serviceExe(root);
  if (!existsSync(exe)) {
    err(`${exe} is missing. Unpack or build the package again.`);
    return 1;
  }
  const shellOnly = shellOnlySettings(deps);
  if (shellOnly.length > 0) {
    err(`Set in this shell but not in ${CONFIG_FILE_NAME}: ${shellOnly.join(', ')}.`);
    err(`The service does not see them. Put them in ${path.join(root, CONFIG_FILE_NAME)}.`);
    return 1;
  }
  const config = loadEnv(packageEnv(deps.env, root));
  const dataDir = config.DSM_DATA_DIR;
  for (const folder of [root, dataDir]) {
    if (path.parse(path.resolve(folder)).root === path.resolve(folder)) {
      err(`${folder} is a drive root. Use a folder of its own.`);
      return 1;
    }
  }
  const external = !holds(root, dataDir);
  if (external && holds(dataDir, root)) {
    err(`The data folder ${dataDir} must not contain the package folder.`);
    return 1;
  }

  const logDir = path.join(root, 'logs');
  await mkdir(logDir, { recursive: true });
  await mkdir(dataDir, { recursive: true });
  if (!(await protect(deps, external ? [root, dataDir] : [root]))) return 1;

  const registered = await deps.run(exe, ['install']);
  if (registered.code !== 0) {
    err(`Registering the service failed (exit code ${registered.code ?? 'none'}).`);
    return 1;
  }
  if (!(await start(deps, config, logDir))) return 1;

  out('The service Aegis is installed and running.');
  out(`Web app: http://localhost:${config.PORT}`);
  out(`Settings: ${path.join(root, CONFIG_FILE_NAME)}`);
  out(`Logs: ${logDir}`);
  out('DayZ, mods and SteamCMD now run with full rights (LocalSystem).');
  return 0;
}

async function uninstall(deps: ServiceDeps): Promise<Outcome> {
  const { root, out, err } = deps;
  if (!(await isElevated(deps))) return 1;
  const installed = await installedService(deps);
  if (!installed) {
    err('Aegis is not installed as a service.');
    return 1;
  }
  const exe = serviceExe(root);
  if (!installed.toLowerCase().includes(exe.toLowerCase())) {
    err(`The Aegis service belongs to another folder: ${installed}. Nothing was changed.`);
    err('Run uninstall from that folder, or remove the service by hand: sc.exe delete Aegis');
    return 1;
  }
  for (const action of ['stopwait', 'uninstall']) {
    const { code } = await deps.run(exe, [action]);
    if (code !== 0) {
      err(`Removing the service failed at "${action}" (exit code ${code ?? 'none'}).`);
      return 1;
    }
  }
  out('The service Aegis is removed. Data, settings, logs and folder rights stay.');
  return 0;
}

async function reported(command: () => Promise<Outcome>, deps: ServiceDeps): Promise<Outcome> {
  try {
    return await command();
  } catch (error) {
    deps.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

export const installService = (deps: ServiceDeps) => reported(() => install(deps), deps);

export const uninstallService = (deps: ServiceDeps) => reported(() => uninstall(deps), deps);
