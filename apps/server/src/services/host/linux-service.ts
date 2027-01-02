// `aegis service install|uninstall` on Linux (DSM-00274): a systemd system unit that runs Aegis
// as an unprivileged account, which must not be able to change the program it runs.
import { existsSync, lstatSync } from 'node:fs';
import { chmod, mkdir, readFile, readlink, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { CONFIG_FILE_NAME, packageEnv } from '../../config/config-file';
import { type EnvConfig, loadEnv } from '../../config/env';

import {
  answers,
  findLink,
  holds,
  hostServiceDeps,
  type Outcome,
  reported,
  type ServiceDeps,
  shellOnlySettings,
} from './service-common';

export interface LinuxServiceDeps extends ServiceDeps {
  uid: number;
  unitPath: string;
  /** Exists only when systemd runs the host. */
  systemdDir: string;
  stat: (file: string) => Promise<{ uid: number; gid: number; mode: number }>;
}

const UNIT = 'aegis.service';
const HEADER = '# Written by `aegis service install`.';
const FOLDER_COMMENT = '# Package folder: ';
const JOURNAL = 'journalctl -u aegis';
const SYSTEMCTL = '/usr/bin/systemctl';
const GETENT = '/usr/bin/getent';
const CHOWN = '/usr/bin/chown';
const CHMOD = '/usr/bin/chmod';
const FIND = '/usr/bin/find';
const ACCOUNT_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const SYSTEM_FOLDERS = new Set([
  '/usr/bin',
  '/usr/sbin',
  '/usr/lib',
  '/usr/local',
  '/usr/share',
  '/var/lib',
  '/var/log',
  '/var/cache',
]);

/** The dependencies that are the machine itself. */
export function linuxHostDeps(): Omit<LinuxServiceDeps, 'root' | 'env' | 'out' | 'err'> {
  return {
    ...hostServiceDeps(),
    uid: process.getuid?.() ?? -1,
    unitPath: `/etc/systemd/system/${UNIT}`,
    systemdDir: '/run/systemd/system',
    stat: async file => {
      const { uid, gid, mode } = await stat(file);
      return { uid, gid, mode };
    },
  };
}

/** Quoting of an `ExecStart=` argument: C escapes, then systemd's specifiers and variables. */
export function execArgument(value: string): string {
  return value.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%').replace(/\$/g, '$$$$');
}

// The script is an argument of `sh`: systemd quotes the executable path by other rules.
function execStart(root: string): string {
  const script = execArgument(`${root}/bin/aegis.sh`);
  return `ExecStart=/bin/sh "${script}"`;
}

export function unitText(root: string, user: string): string {
  return `${HEADER}
${FOLDER_COMMENT}${root}
[Unit]
Description=Aegis
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
Type=exec
User=${user}
${execStart(root)}
Restart=on-failure
RestartSec=10
TimeoutStopSec=30
KillMode=process
OOMPolicy=continue

[Install]
WantedBy=multi-user.target
`;
}

/** Whether `child` is `parent` or inside it. */
function within(parent: string, child: string): boolean {
  const relative = path.posix.relative(parent, child);
  return relative !== '..' && !relative.startsWith('../');
}

/**
 * Why Aegis must not take over this folder, or `undefined`. Pass `root` when `folder` is the data
 * folder: it must not hold the package or be part of the program.
 */
export function unsafeLocation(
  folder: string,
  root: string | undefined,
  homes: readonly string[],
): string | undefined {
  if (folder === '/' || path.posix.dirname(folder) === '/' || SYSTEM_FOLDERS.has(folder)) {
    return `${folder} is a system folder. Use a folder of its own.`;
  }
  if (folder === '/root' || homes.includes(folder)) {
    return `${folder} is a home folder. Use a folder of its own.`;
  }
  if (homes.some(home => within(folder, home))) {
    return `${folder} contains a home folder. Use a folder of its own.`;
  }
  if (root === undefined) return undefined;
  if (within(folder, root)) {
    return `The data folder ${folder} must not be or contain the package folder.`;
  }
  if (['app', 'bin'].some(part => within(`${root}/${part}`, folder))) {
    return `The data folder ${folder} must not be in the program folders app and bin.`;
  }
  return undefined;
}

interface Account {
  name: string;
  uid: number;
  gid: number;
}

interface Plan {
  account: Account;
  config: EnvConfig;
  dataDir: string;
}

function isHostOfSystemd(deps: LinuxServiceDeps): boolean {
  if (deps.uid !== 0) {
    deps.err('Run this command with sudo.');
    return false;
  }
  if (!existsSync(deps.systemdDir)) {
    deps.err('This host does not run systemd.');
    return false;
  }
  return true;
}

/** What systemd knows about the unit name. */
async function unitState(deps: LinuxServiceDeps) {
  const { code, stdout } = await deps.run(SYSTEMCTL, [
    'show',
    UNIT,
    '-p',
    'LoadState',
    '-p',
    'FragmentPath',
  ]);
  if (code !== 0) {
    throw new Error(`Could not query systemd (exit code ${code ?? 'none'}).`);
  }
  const value = (key: string) =>
    stdout
      .split('\n')
      .find(line => line.startsWith(`${key}=`))
      ?.slice(key.length + 1)
      .trim() ?? '';
  return { loadState: value('LoadState'), fragment: value('FragmentPath') };
}

async function serviceAccount(
  deps: LinuxServiceDeps,
  user: string | undefined,
): Promise<Account | undefined> {
  const name = user ?? deps.env['SUDO_USER'];
  if (!name) {
    deps.err('No account to run Aegis as. Name one with --user <name>.');
    return undefined;
  }
  // The name is not echoed: it is an argument of the command.
  const unknown = () => {
    deps.err('There is no such account. Name an existing one with --user <name>.');
    return undefined;
  };
  if (!ACCOUNT_NAME.test(name)) return unknown();
  const { code, stdout } = await deps.run(GETENT, ['passwd', '--', name]);
  const [found, , uid, gid] = stdout.trim().split(':');
  if (code !== 0 || found !== name) return unknown();
  if (Number(uid) === 0) {
    deps.err('Aegis does not run as root. Name another account with --user <name>.');
    return undefined;
  }
  if (Number(gid) === 0) {
    deps.err('Aegis does not run with the group root. Name another account with --user <name>.');
    return undefined;
  }
  return { name, uid: Number(uid), gid: Number(gid) };
}

/** The fields of every passwd line. */
async function listAccounts(deps: LinuxServiceDeps): Promise<string[][]> {
  const { code, stdout } = await deps.run(GETENT, ['passwd']);
  if (code !== 0) throw new Error(`Could not list the accounts (exit code ${code ?? 'none'}).`);
  return stdout.split('\n').map(line => line.split(':'));
}

/** The folder itself, or the closest folder above it that exists. A dangling link exists. */
function nearestExisting(folder: string): string {
  let current = folder;
  while (!lstatSync(current, { throwIfNoEntry: false }) && path.dirname(current) !== current) {
    current = path.dirname(current);
  }
  return current;
}

/** A link in the data folder that points inside it is harmless: nothing follows it. */
async function staysInside(dataDir: string, link: string): Promise<boolean> {
  const target = await realpath(link).catch(async () =>
    path.resolve(path.dirname(link), await readlink(link)),
  );
  return holds(dataDir, target);
}

async function holdsNoLink(
  deps: LinuxServiceDeps,
  root: string,
  dataDir: string,
): Promise<boolean> {
  for (const folder of [root, dataDir]) {
    const existing = nearestExisting(folder);
    if ((await realpath(existing).catch(() => undefined)) !== existing) {
      deps.err(`The path ${folder} goes through a link. Use the real path.`);
      return false;
    }
    if (existing !== folder) continue;
    const link =
      folder === root
        ? await findLink(folder, undefined, dataDir)
        : await findLink(folder, file => staysInside(dataDir, file));
    if (link) {
      // Quoted: the account chooses the name, and this is the terminal of root.
      deps.err(`${JSON.stringify(link)} is a link. Remove it or move it out of this folder.`);
      return false;
    }
  }
  return true;
}

/** Whether the group holds this account and nobody else, as a member or as a primary group. */
async function isPrivateGroup(
  deps: LinuxServiceDeps,
  gid: number,
  account: Account,
  accounts: string[][],
): Promise<boolean> {
  const { code, stdout } = await deps.run(GETENT, ['group', String(gid)]);
  const [name, , , members = ''] = stdout.trim().split(':');
  return (
    code === 0 &&
    name === account.name &&
    members.split(',').every(member => member === '' || member === account.name) &&
    accounts.every(([user, , , primary]) => user === account.name || primary !== String(gid))
  );
}

/** A path in a suggested command: the operator pastes it, so nothing in it may expand. */
function shellArgument(value: string): string {
  return /^[\w./:\\~-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

/** From `folder` up, root's alone: whoever can rename one of these can swap what is below. */
async function isRootOnly(
  deps: LinuxServiceDeps,
  folder: string,
  advice: string,
): Promise<boolean> {
  for (let dir = folder; ; dir = path.dirname(dir)) {
    const { uid, mode } = await deps.stat(dir);
    if (uid !== 0 || (mode & 0o022) !== 0) {
      deps.err(`${dir} must be owned by root and writable by root only. ${advice}`);
      return false;
    }
    if (path.dirname(dir) === dir) return true;
  }
}

/** An existing package or data folder: install must not adopt what a third account prepared. */
async function isTakeable(
  deps: LinuxServiceDeps,
  folder: string,
  account: Account,
  accounts: string[][],
): Promise<boolean> {
  const { uid, gid, mode } = await deps.stat(folder);
  const caller = deps.env['SUDO_UID'];
  if (uid !== 0 && uid !== account.uid && !(caller && uid === Number(caller))) {
    deps.err(
      `${folder} is owned by another account. If Aegis may take it over: sudo chown root ${shellArgument(folder)}`,
    );
    return false;
  }
  const groupWrites =
    (mode & 0o020) !== 0 && gid !== 0 && !(await isPrivateGroup(deps, gid, account, accounts));
  if ((mode & 0o002) !== 0 || groupWrites) {
    deps.err(
      `${folder} can be written by others. Remove that right: sudo chmod go-w ${shellArgument(folder)}`,
    );
    return false;
  }
  return true;
}

async function isGuarded(
  deps: LinuxServiceDeps,
  dataDir: string,
  account: Account,
  accounts: string[][],
): Promise<boolean> {
  const { root } = deps;
  const move = `Move the package, for example to /opt/aegis: sudo mv ${shellArgument(root)} /opt/aegis`;
  if (!(await isRootOnly(deps, path.dirname(root), move))) return false;
  // Inside the package, the folders above are the package and what install closes below it.
  if (!holds(root, dataDir)) {
    const set =
      'Set DSM_DATA_DIR to a folder under root-owned folders, for example /opt/aegis-data.';
    if (!(await isRootOnly(deps, nearestExisting(path.dirname(dataDir)), set))) return false;
  }
  for (const folder of [root, dataDir]) {
    if (nearestExisting(folder) !== folder) continue;
    if (!(await isTakeable(deps, folder, account, accounts))) return false;
  }
  return true;
}

async function canReach(
  deps: LinuxServiceDeps,
  root: string,
  dataDir: string,
  account: Account,
): Promise<boolean> {
  const parents = [path.dirname(root)];
  if (!holds(root, dataDir)) parents.push(nearestExisting(path.dirname(dataDir)));
  for (const parent of parents) {
    const { code } = await deps.run('/usr/sbin/runuser', [
      '-u',
      account.name,
      '--',
      '/usr/bin/test',
      '-x',
      parent,
    ]);
    if (code !== 0) {
      deps.err(`The account ${account.name} cannot reach ${parent}.`);
      return false;
    }
  }
  return true;
}

/** Everything that can refuse the install; changes nothing. */
async function check(deps: LinuxServiceDeps, user: string | undefined): Promise<Plan | undefined> {
  const { root, err } = deps;
  if (!isHostOfSystemd(deps)) return undefined;
  const account = await serviceAccount(deps, user);
  if (!account) return undefined;
  const unit = await unitState(deps);
  if (unit.loadState !== 'not-found') {
    err(`Aegis is already installed: ${unit.fragment || UNIT}. Nothing was changed.`);
    return undefined;
  }
  const shellOnly = shellOnlySettings(deps);
  if (shellOnly.length > 0) {
    err(`Set in this shell but not in ${CONFIG_FILE_NAME}: ${shellOnly.join(', ')}.`);
    err(`The service does not see them. Put them in ${path.join(root, CONFIG_FILE_NAME)}.`);
    return undefined;
  }
  const config = loadEnv(packageEnv(deps.env, root));
  const dataDir = path.resolve(config.DSM_DATA_DIR);

  for (const folder of [root, dataDir]) {
    if (/\p{Cc}/u.test(folder) || folder.endsWith('\\')) {
      err(`${JSON.stringify(folder)} has a control character or ends in "\\". Rename the folder.`);
      return undefined;
    }
  }
  const accounts = await listAccounts(deps);
  const homes = accounts.flatMap(fields => fields[5] || []);
  const unsafe = unsafeLocation(root, undefined, homes) ?? unsafeLocation(dataDir, root, homes);
  if (unsafe) {
    err(unsafe);
    return undefined;
  }

  if (!(await holdsNoLink(deps, root, dataDir))) return undefined;
  if (!(await isGuarded(deps, dataDir, account, accounts))) return undefined;
  if (!(await canReach(deps, root, dataDir, account))) return undefined;
  const settings = path.join(root, CONFIG_FILE_NAME);
  if (existsSync(settings) && !(await isPrivateGroup(deps, account.gid, account, accounts))) {
    err(
      `Others share the group of ${account.name} and could read ${settings}. Use an account with a group of its own.`,
    );
    return undefined;
  }
  return { account, config, dataDir };
}

type Step = [folder: string, command: string, args: string[]];

async function runAll(deps: LinuxServiceDeps, steps: Step[]): Promise<boolean> {
  for (const [folder, command, args] of steps) {
    const { code } = await deps.run(command, args);
    if (code !== 0) {
      deps.err(
        `Could not set the permissions of ${folder} (${path.posix.basename(command)} exit code ${code ?? 'none'}).`,
      );
      return false;
    }
  }
  return true;
}

/** The package, then every folder down to the data folder that install makes or closes. */
function topFolders(root: string, dataDir: string): string[] {
  const below: string[] = [];
  if (holds(root, dataDir)) {
    let dir = root;
    for (const part of path.relative(root, dataDir).split(path.sep)) {
      dir = path.join(dir, part);
      below.push(dir);
    }
  } else {
    let dir = dataDir;
    do {
      below.unshift(dir);
      dir = path.dirname(dir);
    } while (!lstatSync(dir, { throwIfNoEntry: false }));
  }
  return [root, ...below];
}

/**
 * Makes each top folder root's, top down. Its parent is then writable by root only, so the account
 * cannot swap it for a link after the `realpath` check, and `chmod` follows nothing.
 */
async function closeTopFolders(deps: LinuxServiceDeps, dataDir: string): Promise<boolean> {
  for (const dir of topFolders(deps.root, dataDir)) {
    await mkdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    if (!(await runAll(deps, [[dir, CHOWN, ['-h', 'root:root', dir]]]))) return false;
    if ((await realpath(dir).catch(() => undefined)) !== dir) {
      deps.err(`${dir} is a link. Remove it or move it out of this folder.`);
      return false;
    }
    const mode = dir === dataDir ? '0700' : '0755';
    if (!(await runAll(deps, [[dir, CHMOD, [mode, dir]]]))) return false;
  }
  return true;
}

/**
 * `chown -R` changes a folder after its contents, so the account can add entries during the walk.
 * `find` tests a folder before it lists it: printing nothing covers the whole tree.
 */
async function isFrozen(deps: LinuxServiceDeps, trees: string[]): Promise<boolean> {
  const loose = ['(', '!', '-uid', '0', '-o', '!', '-type', 'l', '-perm', '/022', ')'];
  const { code, stdout } = await deps.run(FIND, [...trees, ...loose, '-print', '-quit']);
  if (code === 0 && stdout === '') return true;
  // Quoted: the account chooses the name, and this is the terminal of root.
  const found = stdout
    ? `${JSON.stringify(stdout.trimEnd())} is still not root's alone`
    : `find exit code ${code ?? 'none'}`;
  deps.err(
    `Could not take over ${trees.join(' and ')}: ${found}. Stop the game servers and other processes of the account, then run install again.`,
  );
  return false;
}

/** Program files to root, read-only for the account; the data folder to the account only. */
async function protect(deps: LinuxServiceDeps, { account, dataDir }: Plan): Promise<boolean> {
  const { root } = deps;
  deps.out('Setting folder permissions…');
  if (!(await closeTopFolders(deps, dataDir))) return false;

  // The account must lose both trees before anything follows a path inside them.
  const trees = holds(root, dataDir) ? [root] : [root, dataDir];
  const label = trees.join(' and ');
  const frozen = await runAll(deps, [
    [label, CHOWN, ['-R', '-h', 'root:root', ...trees]],
    [label, CHMOD, ['-R', 'go-w', ...trees]],
  ]);
  if (!frozen || !(await isFrozen(deps, trees))) return false;
  if (!(await holdsNoLink(deps, root, dataDir))) return false;

  // The settings file first: the data steps can take minutes.
  const settings = path.join(root, CONFIG_FILE_NAME);
  const hasSettings = existsSync(settings);
  const hide: Step[] = hasSettings
    ? [
        [settings, CHOWN, [`root:${account.gid}`, settings]],
        [settings, CHMOD, ['0640', settings]],
      ]
    : [];
  const skip = ['-samefile', dataDir, ...(hasSettings ? ['-o', '-samefile', settings] : [])];
  const program = [root, '(', ...skip, ')', '-prune', '-o', '!', '-type', 'l', '-exec'];
  return runAll(deps, [
    ...hide,
    [root, FIND, [...program, CHMOD, 'u+rwX,go+rX,go-w', '{}', '+']],
    [dataDir, CHMOD, ['-R', 'u+rwX,go=', dataDir]],
    // Ownership last: until here the account cannot change the tree.
    [dataDir, CHOWN, ['-R', '-h', `${account.uid}:${account.gid}`, dataDir]],
  ]);
}

async function register(deps: LinuxServiceDeps, account: Account): Promise<boolean> {
  await writeFile(deps.unitPath, unitText(deps.root, account.name), { flag: 'wx' });
  // World-readable as any systemd unit; this one holds no setting.
  await chmod(deps.unitPath, 0o644);
  const failed = (step: string, code: number | null, then: string) => {
    deps.err(
      `Registering the service failed at "systemctl ${step}" (exit code ${code ?? 'none'}). ${then}`,
    );
    return false;
  };
  const reloaded = await deps.run(SYSTEMCTL, ['daemon-reload']);
  if (reloaded.code !== 0) {
    // systemd may not know the unit, and then `uninstall` would not remove it.
    await rm(deps.unitPath);
    return failed('daemon-reload', reloaded.code, 'The unit file was removed.');
  }
  const enabled = await deps.run(SYSTEMCTL, ['enable', UNIT]);
  if (enabled.code !== 0) {
    return failed('enable', enabled.code, '`service uninstall` removes what was written.');
  }
  return true;
}

async function start(deps: LinuxServiceDeps, config: EnvConfig): Promise<boolean> {
  if (!(await deps.portFree(config.HOST, config.PORT))) {
    deps.err(`Aegis is installed but not running: port ${config.PORT} is in use.`);
    deps.err(`See: ${JOURNAL}`);
    return false;
  }
  const started = (await deps.run(SYSTEMCTL, ['start', UNIT])).code === 0;
  if (started && (await answers(deps, config))) return true;
  // Ends the restart loop of a service that cannot run.
  await deps.run(SYSTEMCTL, ['stop', UNIT]);
  deps.err(`Aegis is installed but not running. See: ${JOURNAL}`);
  return false;
}

async function install(deps: LinuxServiceDeps, user: string | undefined): Promise<Outcome> {
  const { root, out } = deps;
  const plan = await check(deps, user);
  if (!plan) return 1;
  if (!(await protect(deps, plan))) return 1;
  if (!(await register(deps, plan.account))) return 1;
  if (!(await start(deps, plan.config))) return 1;

  out('The service Aegis is installed and running.');
  out(`Account: ${plan.account.name}`);
  out(`Web app: http://localhost:${plan.config.PORT}`);
  out(`Settings: ${path.join(root, CONFIG_FILE_NAME)}`);
  out(`Logs: ${JOURNAL}`);
  out(
    `The account ${plan.account.name} must own the DayZ server and SteamCMD folders outside the data folder.`,
  );
  return 0;
}

/** Says why the unit is left alone and how to remove it by hand. */
async function refuseForeignUnit(deps: LinuxServiceDeps, unit: string): Promise<Outcome> {
  const text = await readFile(unit, 'utf8').catch(() => '');
  const folder = text.split('\n').find(line => line.startsWith(FOLDER_COMMENT));
  deps.err(`${unit} was not written for this folder. Nothing was changed.`);
  if (folder) deps.err(folder);
  deps.err(
    `Run uninstall from that folder, or remove the service by hand: sudo systemctl disable --now aegis, delete ${unit}, sudo systemctl daemon-reload`,
  );
  return 1;
}

async function uninstall(deps: LinuxServiceDeps): Promise<Outcome> {
  const { root, unitPath, out, err } = deps;
  if (!isHostOfSystemd(deps)) return 1;
  const { loadState, fragment } = await unitState(deps);
  if (loadState === 'not-found') {
    err('Aegis is not installed as a service.');
    return 1;
  }
  const lines = (await readFile(unitPath, 'utf8').catch(() => '')).split('\n');
  if (fragment !== unitPath || lines[0] !== HEADER || !lines.includes(execStart(root))) {
    return refuseForeignUnit(deps, fragment || unitPath);
  }

  const disabled = await deps.run(SYSTEMCTL, ['disable', '--now', UNIT]);
  if (disabled.code !== 0) {
    err(`Removing the service failed at "disable" (exit code ${disabled.code ?? 'none'}).`);
    return 1;
  }
  await rm(unitPath);
  const reloaded = await deps.run(SYSTEMCTL, ['daemon-reload']);
  if (reloaded.code !== 0) {
    err(`Removing the service failed at "daemon-reload" (exit code ${reloaded.code ?? 'none'}).`);
    return 1;
  }
  // Fails when the unit never failed, so the result does not matter.
  await deps.run(SYSTEMCTL, ['reset-failed', UNIT]);
  out('The service Aegis is removed. Data, settings, ownership and permissions stay.');
  return 0;
}

export const installService = (deps: LinuxServiceDeps, user?: string) =>
  reported(() => install(deps, user), deps);

export const uninstallService = (deps: LinuxServiceDeps) => reported(() => uninstall(deps), deps);
