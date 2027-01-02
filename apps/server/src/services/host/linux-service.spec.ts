import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  execArgument,
  installService,
  linuxHostDeps,
  type LinuxServiceDeps,
  uninstallService,
  unitText,
  unsafeLocation,
} from './linux-service';

// Every system tool is a fake: no test runs systemctl, chown, chmod, find or runuser.

const ON_LINUX = process.platform !== 'win32';

let base: string;
let root: string;
let unitPath: string;
let systemdDir: string;

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-linux-service-')));
  root = path.join(base, 'pkg');
  unitPath = path.join(base, 'etc', 'aegis.service');
  systemdDir = path.join(base, 'systemd');
  fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
  fs.mkdirSync(path.dirname(unitPath));
  fs.mkdirSync(systemdDir);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

type Stat = { uid: number; gid: number; mode: number };

interface Fake {
  env?: Record<string, string | undefined>;
  uid?: number;
  /** Passwd lines by account name. */
  accounts?: Record<string, string>;
  /** Group lines by gid. */
  groups?: Record<number, string>;
  /** Anything not listed belongs to root with mode 755. */
  stats?: Record<string, Partial<Stat>>;
  loadState?: string;
  fragment?: string;
  /** Exit code of a command, or `undefined` for 0. `line` is the command name and its arguments. */
  code?: (line: string) => number | null | undefined;
  portFree?: boolean;
  /** What the check of the frozen trees prints. */
  loose?: string;
  health?: () => Promise<Response>;
}

const passwd = (name: string, uid: number, home = `/home/${name}`) =>
  `${name}:x:${uid}:${uid}::${home}:/bin/bash`;

function fake(options: Fake = {}) {
  const calls: [string, ...string[]][] = [];
  const out: string[] = [];
  const err: string[] = [];
  const urls: string[] = [];
  let clock = 0;
  const accounts = options.accounts ?? {
    root: passwd('root', 0, '/root'),
    aegis: passwd('aegis', 1000),
    other: passwd('other', 1001),
  };
  const groups = options.groups ?? { 1000: 'aegis:x:1000:', 1001: 'other:x:1001:' };
  const deps: LinuxServiceDeps = {
    root,
    env: options.env ?? { SUDO_USER: 'aegis' },
    uid: options.uid ?? 0,
    unitPath,
    systemdDir,
    stat: async file => ({ uid: 0, gid: 0, mode: 0o40755, ...options.stats?.[file] }),
    run: async (command, args) => {
      calls.push([command, ...args]);
      const line = [path.posix.basename(command), ...args].join(' ');
      const forced = options.code?.(line);
      if (forced !== undefined) return { code: forced, stdout: '' };
      let stdout = '';
      if (line.startsWith('getent passwd --')) {
        const found = accounts[args[2] ?? ''];
        if (found === undefined) return { code: 2, stdout: '' };
        stdout = `${found}\n`;
      } else if (line === 'getent passwd') {
        stdout = `${Object.values(accounts).join('\n')}\n`;
      } else if (line.startsWith('getent group')) {
        stdout = `${groups[Number(args[1])] ?? ''}\n`;
      } else if (line.endsWith('-print -quit')) {
        stdout = options.loose ?? '';
      } else if (line.startsWith('systemctl show')) {
        stdout = `LoadState=${options.loadState ?? 'not-found'}\nFragmentPath=${options.fragment ?? ''}\n`;
      }
      return { code: 0, stdout };
    },
    out: line => out.push(line),
    err: line => err.push(line),
    portFree: async () => options.portFree ?? true,
    fetch: (async (url: string) => {
      urls.push(url);
      return options.health ? options.health() : new Response('ok');
    }) as typeof fetch,
    sleep: async ms => {
      clock += ms;
    },
    now: () => clock,
  };
  const lines = () => calls.map(([command, ...args]) => [command, ...args].join(' '));
  return {
    deps,
    calls,
    lines,
    urls,
    out: () => out.join('\n'),
    err: () => err.join('\n'),
    /** Commands that change the host. */
    changes: () => lines().filter(line => /\/(chown|chmod|find) |\/systemctl (?!show)/.test(line)),
    systemctl: () =>
      calls.filter(([command]) => command === '/usr/bin/systemctl').map(([, ...args]) => args),
  };
}

const conf = (text: string) => fs.writeFileSync(path.join(root, 'aegis.conf'), text);
const dataDir = () => path.join(root, 'manager-data');
/** A directory link that needs no elevation on Windows. */
const link = (target: string, at: string) => fs.symlinkSync(target, at, 'junction');

/** Exit 1, the reason named, no file, permission or unit changed. */
async function expectRefusal(f: ReturnType<typeof fake>, ...reasons: string[]) {
  const before = fs.readdirSync(base, { recursive: true }).sort();

  expect(await installService(f.deps)).toBe(1);

  for (const reason of reasons) expect(f.err()).toContain(reason);
  expect(f.changes()).toEqual([]);
  expect(fs.readdirSync(base, { recursive: true }).sort()).toEqual(before);
}

describe('a successful install (AC-1, AC-6)', () => {
  it('sets ownership and rights, registers the unit, then starts it, with absolute commands', async () => {
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    const data = dataDir();
    const loose = ['(', '!', '-uid', '0', '-o', '!', '-type', 'l', '-perm', '/022', ')'];
    const skip = ['(', '-samefile', data, ')', '-prune', '-o', '!', '-type', 'l', '-exec'];
    expect(f.calls).toEqual([
      ['/usr/bin/getent', 'passwd', '--', 'aegis'],
      ['/usr/bin/systemctl', 'show', 'aegis.service', '-p', 'LoadState', '-p', 'FragmentPath'],
      ['/usr/bin/getent', 'passwd'],
      ['/usr/sbin/runuser', '-u', 'aegis', '--', '/usr/bin/test', '-x', base],
      ['/usr/bin/chown', '-h', 'root:root', root],
      ['/usr/bin/chmod', '0755', root],
      ['/usr/bin/chown', '-h', 'root:root', data],
      ['/usr/bin/chmod', '0700', data],
      ['/usr/bin/chown', '-R', '-h', 'root:root', root],
      ['/usr/bin/chmod', '-R', 'go-w', root],
      ['/usr/bin/find', root, ...loose, '-print', '-quit'],
      ['/usr/bin/find', root, ...skip, '/usr/bin/chmod', 'u+rwX,go+rX,go-w', '{}', '+'],
      ['/usr/bin/chmod', '-R', 'u+rwX,go=', data],
      ['/usr/bin/chown', '-R', '-h', '1000:1000', data],
      ['/usr/bin/systemctl', 'daemon-reload'],
      ['/usr/bin/systemctl', 'enable', 'aegis.service'],
      ['/usr/bin/systemctl', 'start', 'aegis.service'],
    ]);
    expect(fs.existsSync(data)).toBe(true);
  });

  it('writes the unit for this package and account', async () => {
    const f = fake();

    await installService(f.deps);

    expect(fs.readFileSync(unitPath, 'utf8')).toBe(unitText(root, 'aegis'));
    expect(f.urls).toEqual(['http://127.0.0.1:5000/api/v1/health']);
  });

  it.runIf(ON_LINUX)('leaves the unit world-readable and writable by its owner only', async () => {
    await installService(fake().deps);

    expect(fs.statSync(unitPath).mode & 0o777).toBe(0o644);
  });

  it('prints the account, web address, settings file, journal command and folder note', async () => {
    conf('PORT=8123\n');
    const f = fake({ env: { SUDO_USER: 'aegis' } });

    expect(await installService(f.deps)).toBe(0);

    expect(f.out()).toContain('Account: aegis');
    expect(f.out()).toContain('http://localhost:8123');
    expect(f.out()).toContain(path.join(root, 'aegis.conf'));
    expect(f.out()).toContain('journalctl -u aegis');
    expect(f.out()).toContain('must own the DayZ server and SteamCMD folders');
    expect(f.err()).toBe('');
  });

  it('hides the settings file before the data steps, and never opens it again', async () => {
    conf('PORT=8123\n');
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    const settings = path.join(root, 'aegis.conf');
    const data = dataDir();
    const find = `/usr/bin/find ${root} ( -samefile ${data} -o -samefile ${settings} ) -prune -o`;
    const lines = f.lines();
    const own = lines.indexOf(`/usr/bin/chown root:1000 ${settings}`);
    expect(lines[own - 2]).toBe(`/usr/bin/chmod -R go-w ${root}`);
    expect(lines.slice(own - 1, own + 5)).toEqual([
      `/usr/bin/find ${root} ( ! -uid 0 -o ! -type l -perm /022 ) -print -quit`,
      `/usr/bin/chown root:1000 ${settings}`,
      `/usr/bin/chmod 0640 ${settings}`,
      `${find} ! -type l -exec /usr/bin/chmod u+rwX,go+rX,go-w {} +`,
      `/usr/bin/chmod -R u+rwX,go= ${data}`,
      `/usr/bin/chown -R -h 1000:1000 ${data}`,
    ]);
  });

  it.each([
    ['inside the package', () => [root, path.join(root, 'var'), path.join(root, 'var', 'data')]],
    [
      'outside it',
      () => [path.join(base, 'a'), path.join(base, 'a', 'b'), path.join(base, 'a', 'b', 'data')],
    ],
  ])('closes every folder down to a new data folder %s, top-down', async (_name, folders) => {
    const list = folders();
    if (list[0] !== root) list.unshift(root);
    const data = list.at(-1) as string;
    conf(`DSM_DATA_DIR=${data}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    const closing = f.lines().filter(line => / (-h root:root|0755|0700) /.test(line));
    expect(closing.filter(line => !line.includes(' -R '))).toEqual(
      list.flatMap(dir => [
        `/usr/bin/chown -h root:root ${dir}`,
        `/usr/bin/chmod ${dir === data ? '0700' : '0755'} ${dir}`,
      ]),
    );
  });

  it('protects a data folder outside the package, and checks that the account reaches it', async () => {
    const data = path.join(base, 'outer', 'data');
    fs.mkdirSync(path.join(base, 'outer'));
    conf(`DSM_DATA_DIR=${data}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    expect(f.lines()).toContain(`/usr/sbin/runuser -u aegis -- /usr/bin/test -x ${base}`);
    expect(f.lines()).toContain(
      `/usr/sbin/runuser -u aegis -- /usr/bin/test -x ${path.join(base, 'outer')}`,
    );
    expect(f.lines()).toContain(`/usr/bin/chown -R -h 1000:1000 ${data}`);
    expect(f.lines()).toContain(`/usr/bin/chown -R -h root:root ${root} ${data}`);
    expect(f.lines()).toContain(`/usr/bin/chmod -R go-w ${root} ${data}`);
    expect(f.lines()).toContain(
      `/usr/bin/find ${root} ${data} ( ! -uid 0 -o ! -type l -perm /022 ) -print -quit`,
    );
    expect(f.lines()).toContain(`/usr/bin/chmod -R u+rwX,go= ${data}`);
    expect(fs.existsSync(data)).toBe(true);
  });

  it('hands over a data folder that already has files', async () => {
    fs.mkdirSync(path.join(dataDir(), 'db'), { recursive: true });
    fs.writeFileSync(path.join(dataDir(), 'db', 'aegis.db'), 'made by root');
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    expect(f.lines()).toContain(`/usr/bin/chown -R -h 1000:1000 ${dataDir()}`);
    expect(fs.readFileSync(path.join(dataDir(), 'db', 'aegis.db'), 'utf8')).toBe('made by root');
  });

  it('accepts shell settings that the config file repeats', async () => {
    conf('PORT=8123\n');

    expect(await installService(fake({ env: { SUDO_USER: 'aegis', PORT: '8123' } }).deps)).toBe(0);
  });
});

describe('the service account (AC-2, AC-3)', () => {
  it.each([
    ['from sudo', { SUDO_USER: 'aegis' }],
    ['from a root shell', {}],
  ])('uses --user instead of the caller %s', async (_name, env) => {
    const f = fake({ env });

    expect(await installService(f.deps, 'other')).toBe(0);

    expect(fs.readFileSync(unitPath, 'utf8')).toContain('\nUser=other\n');
    expect(f.lines()).toContain(`/usr/bin/chown -R -h 1001:1001 ${dataDir()}`);
    expect(f.out()).toContain('Account: other');
  });

  it.each<[string, Record<string, string>, string | undefined, string]>([
    ['a root shell without --user', {}, undefined, '--user'],
    ['sudo called by root', { SUDO_USER: 'root' }, undefined, 'does not run as root'],
    ['--user root', { SUDO_USER: 'aegis' }, 'root', 'does not run as root'],
    ['an unknown account', { SUDO_USER: 'aegis' }, 'nobody-here', 'no such account'],
    ['a name that is no account name', { SUDO_USER: 'aegis' }, 'a b;c', 'no such account'],
    ['a numeric id as the name', { SUDO_USER: 'aegis' }, '0', 'no such account'],
  ])('refuses %s', async (_name, env, user, reason) => {
    const f = fake({ env });

    expect(await installService(f.deps, user)).toBe(1);

    expect(f.err()).toContain(reason);
    expect(f.changes()).toEqual([]);
    expect(fs.existsSync(unitPath)).toBe(false);
    expect(fs.existsSync(dataDir())).toBe(false);
  });

  it('refuses any account with uid 0, whatever its name', async () => {
    const f = fake({ accounts: { toor: passwd('toor', 0) }, env: { SUDO_USER: 'toor' } });

    await expectRefusal(f, 'does not run as root');
  });

  it('refuses an account whose primary group is root', async () => {
    const f = fake({ accounts: { aegis: 'aegis:x:1000:0::/home/aegis:/bin/bash' } });

    await expectRefusal(f, 'group root');
  });

  it('refuses when the account database answers with another name', async () => {
    const f = fake({ accounts: { aegis: passwd('someone', 1000) } });

    await expectRefusal(f, 'no such account');
  });
});

describe('the caller and the host (AC-4)', () => {
  it.each([
    ['install', installService],
    ['uninstall', uninstallService],
  ])('%s needs root and runs nothing without it', async (_name, command) => {
    const f = fake({ uid: 1000 });

    expect(await command(f.deps)).toBe(1);

    expect(f.err()).toContain('Run this command with sudo.');
    expect(f.calls).toEqual([]);
  });

  it.each([
    ['install', installService],
    ['uninstall', uninstallService],
  ])('%s refuses a host without systemd', async (_name, command) => {
    fs.rmSync(systemdDir, { recursive: true });
    const f = fake();

    expect(await command(f.deps)).toBe(1);

    expect(f.err()).toContain('does not run systemd');
    expect(f.calls).toEqual([]);
  });

  it.each([
    [1, 'exit code 1'],
    [null, 'exit code none'],
  ])('stops when systemd cannot be queried (%s)', async (code, message) => {
    const f = fake({ code: line => (line.startsWith('systemctl show') ? code : undefined) });

    await expectRefusal(f, message);
  });

  it('stops when the accounts cannot be listed', async () => {
    const f = fake({ code: line => (line === 'getent passwd' ? 1 : undefined) });

    await expectRefusal(f, 'Could not list the accounts');
  });
});

describe('unsafe locations (AC-5)', () => {
  it.each([
    '/',
    '/opt',
    '/srv',
    '/home',
    '/etc',
    '/usr/bin',
    '/usr/sbin',
    '/usr/lib',
    '/usr/local',
    '/usr/share',
    '/var/lib',
    '/var/log',
    '/var/cache',
    '/root',
    '/home/op',
    '/srv/homes/svc',
  ])('refuses %s', folder => {
    expect(unsafeLocation(folder, undefined, ['/home/op', '/srv/homes/svc'])).toContain(folder);
  });

  it('refuses a folder that contains a home folder', () => {
    expect(unsafeLocation('/srv/homes', undefined, ['/srv/homes/svc'])).toContain(
      'contains a home folder',
    );
  });

  it.each(['app', 'bin', 'app/data', 'bin/a/b'])(
    'refuses a data folder at %s of the package',
    part => {
      expect(unsafeLocation(`/opt/aegis/${part}`, '/opt/aegis', [])).toContain(
        'program folders app and bin',
      );
    },
  );

  it.each(['apps', 'binary', 'data/app'])('accepts a data folder at %s of the package', part => {
    expect(unsafeLocation(`/opt/aegis/${part}`, '/opt/aegis', [])).toBeUndefined();
  });

  it.runIf(ON_LINUX).each(['app', 'bin'])('install refuses DSM_DATA_DIR=%s', async part => {
    conf(`DSM_DATA_DIR=${part}\n`);

    await expectRefusal(fake(), 'program folders');
  });

  it.each(['/opt/aegis', '/home/op/aegis', '/var/lib/aegis', '/usr/local/aegis', '/root/aegis'])(
    'accepts %s',
    folder => {
      expect(unsafeLocation(folder, undefined, ['/home/op'])).toBeUndefined();
    },
  );

  it.each([
    ['is the package', '/opt/aegis'],
    ['contains the package', '/opt/stack'],
  ])('refuses a data folder that %s', (_name, data) => {
    const pkg = data === '/opt/stack' ? '/opt/stack/aegis' : data;

    expect(unsafeLocation(data, pkg, [])).toContain('must not be or contain the package');
  });

  it.each([
    ['inside the package', '/opt/aegis/manager-data'],
    ['beside it', '/opt/aegis-data'],
    ['whose name only begins like the way up', '/opt/aegis/..data'],
  ])('accepts a data folder %s', (_name, data) => {
    expect(unsafeLocation(data, '/opt/aegis', [])).toBeUndefined();
  });

  it('refuses a data folder that is the package folder', async () => {
    conf(`DSM_DATA_DIR=${root}\n`);

    await expectRefusal(fake(), 'must not be or contain the package folder');
  });

  it.runIf(ON_LINUX)('refuses a data folder that is a home folder', async () => {
    const home = path.join(base, 'home');
    fs.mkdirSync(home);
    conf(`DSM_DATA_DIR=${home}\n`);

    await expectRefusal(fake({ accounts: { aegis: passwd('aegis', 1000, home) } }), 'home folder');
  });

  it.runIf(ON_LINUX)('refuses a data folder that is a system folder', async () => {
    conf('DSM_DATA_DIR=/var/lib\n');

    await expectRefusal(fake(), '/var/lib is a system folder');
  });

  it.runIf(ON_LINUX)('refuses a package folder that is a home folder', async () => {
    await expectRefusal(
      fake({ accounts: { aegis: passwd('aegis', 1000, root) } }),
      `${root} is a home folder`,
    );
  });
});

describe('other unsafe setups (AC-5)', () => {
  it('refuses when a unit already exists and names it', async () => {
    const f = fake({ loadState: 'loaded', fragment: '/lib/systemd/system/aegis.service' });

    await expectRefusal(f, 'already installed: /lib/systemd/system/aegis.service');
  });

  it('refuses a masked unit without a file path', async () => {
    await expectRefusal(fake({ loadState: 'masked' }), 'already installed: aegis.service');
  });

  it('names shell settings that the config file lacks, never their values', async () => {
    const f = fake({
      env: { SUDO_USER: 'aegis', PORT: '8765', STEAM_VAULT_KEY: 'secret-marker' },
    });

    await expectRefusal(f, 'PORT, STEAM_VAULT_KEY', path.join(root, 'aegis.conf'));
    expect(f.err()).not.toMatch(/8765|secret-marker/);
  });

  it('refuses a broken config file without showing its values', async () => {
    conf('PORT=secret-marker\n');
    const f = fake();

    await expectRefusal(f, 'line 1');
    expect(f.err()).not.toContain('secret-marker');
  });

  it.each([
    ['a newline', 'pk\ng'],
    ['a control character', 'pk\u0001g'],
    ['a trailing backslash', 'pkg\\'],
  ])('refuses a package path with %s', async (_name, name) => {
    const f = fake();
    f.deps.root = path.join(base, name);

    await expectRefusal(f, 'control character');
  });

  it('refuses a data path with a control character', async () => {
    conf('DSM_DATA_DIR=da\u0001ta\n');

    await expectRefusal(fake(), 'control character');
  });
});

describe('links (AC-5)', () => {
  let outside: string;
  beforeEach(() => {
    outside = path.join(base, 'outside');
    fs.mkdirSync(outside);
  });

  it('refuses a link deep inside the package, even one that points inside it', async () => {
    fs.mkdirSync(path.join(root, 'app', 'deep'), { recursive: true });
    const at = path.join(root, 'app', 'deep', 'bin');
    link(path.join(root, 'bin'), at);

    await expectRefusal(fake(), `${JSON.stringify(at)} is a link`);
  });

  it('refuses a link in the data folder that points outside it', async () => {
    fs.mkdirSync(path.join(dataDir(), 'steam'), { recursive: true });
    const at = path.join(dataDir(), 'steam', 'out');
    link(outside, at);

    await expectRefusal(fake(), `${JSON.stringify(at)} is a link`);
  });

  it('refuses a link in the data folder that points into the package', async () => {
    fs.mkdirSync(dataDir());
    const at = path.join(dataDir(), 'program');
    link(path.join(root, 'bin'), at);

    await expectRefusal(fake(), `${JSON.stringify(at)} is a link`);
  });

  it('refuses a dangling link that points outside the data folder', async () => {
    fs.mkdirSync(dataDir());
    const at = path.join(dataDir(), 'gone');
    link(path.join(outside, 'missing'), at);

    await expectRefusal(fake(), `${JSON.stringify(at)} is a link`);
  });

  it.each([
    ['an existing target', true],
    ['a missing target', false],
  ])('accepts a link that stays in the data folder, with %s (D-9)', async (_name, exists) => {
    fs.mkdirSync(dataDir());
    const target = path.join(dataDir(), 'target');
    if (exists) fs.mkdirSync(target);
    link(target, path.join(dataDir(), 'alias'));

    expect(await installService(fake().deps)).toBe(0);
  });

  it('refuses a data folder that is itself a link', async () => {
    link(outside, dataDir());

    await expectRefusal(fake(), `${JSON.stringify(dataDir())} is a link`);
  });

  it('refuses a data path that goes through a link', async () => {
    const via = path.join(base, 'via');
    link(outside, via);
    const data = path.join(via, 'data');
    conf(`DSM_DATA_DIR=${data}\n`);

    await expectRefusal(fake(), `${data} goes through a link`);
  });

  it('checks again once the trees are frozen, before the settings and data steps', async () => {
    conf('PORT=8123\n');
    const at = path.join(dataDir(), 'added');
    const f = fake();
    const run = f.deps.run;
    f.deps.run = async (command, args) => {
      if (args[1] === 'go-w') link(outside, at);
      return run(command, args);
    };

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${JSON.stringify(at)} is a link`);
    expect(f.lines().at(-1)).toContain('-print -quit');
    expect(fs.existsSync(unitPath)).toBe(false);
  });
});

// The fake `chmod` changes the mode for real, following links as the tool does.
describe('a folder swapped for a link while it is closed (SR-2)', () => {
  it.each([
    ['the package folder', () => root, () => dataDir()],
    ['the data folder', () => dataDir(), () => dataDir()],
    ['a folder between them', () => path.join(root, 'var'), () => path.join(root, 'var', 'data')],
    ['an external data folder', () => path.join(base, 'data'), () => path.join(base, 'data')],
    [
      'a folder above an external data folder',
      () => path.join(base, 'new'),
      () => path.join(base, 'new', 'data'),
    ],
  ])('fails and leaves the target alone: %s', async (_name, swapped, data) => {
    const at = swapped();
    const target = path.join(base, 'target');
    fs.mkdirSync(target);
    fs.chmodSync(target, 0o750);
    const mode = fs.statSync(target).mode;
    conf(`DSM_DATA_DIR=${data()}\n`);
    const f = fake();
    const run = f.deps.run;
    let after: number | undefined;
    f.deps.run = async (command, args) => {
      const result = await run(command, args);
      if (command === '/usr/bin/chmod' && /^0\d+$/.test(args[0] ?? '')) {
        const file = args[1] ?? '';
        if (file.startsWith(base)) fs.chmodSync(file, Number.parseInt(args[0] ?? '', 8));
      }
      if (command === '/usr/bin/chown' && args[0] === '-h' && args[2] === at) {
        fs.renameSync(at, `${at}.moved`);
        link(target, at);
        after = f.calls.length;
      }
      return result;
    };

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${at} is a link`);
    expect(after).toBe(f.calls.length);
    expect(fs.statSync(target).mode).toBe(mode);
    expect(fs.existsSync(unitPath)).toBe(false);
  });
});

describe('the folders above (AC-5)', () => {
  const dir = (mode: number, uid = 0, gid = 0) => ({ mode: 0o40000 | mode, uid, gid });
  const unsafe = [
    ['belongs to the account', dir(0o755, 1000, 1000)],
    ['belongs to another user', dir(0o755, 1001, 1001)],
    ['may be written by the root group', dir(0o775)],
    ['may be written by the account group', dir(0o775, 0, 1000)],
    ['may be written by anyone', dir(0o757)],
    ['is sticky and writable by anyone', dir(0o1777)],
  ] as const;

  it.each(unsafe)('refuses when the folder above the package %s', async (_name, stat) => {
    const f = fake({ stats: { [base]: stat } });

    await expectRefusal(f, `${base} must be owned by root`, `sudo mv ${root} /opt/aegis`);
  });

  it('checks every folder up to the top', async () => {
    const top = path.parse(base).root;

    await expectRefusal(fake({ stats: { [top]: dir(0o777) } }), `${top} must be owned by root`);
  });

  it('quotes a package path in the suggested command so that nothing in it expands', async () => {
    const f = fake({ stats: { [base]: dir(0o777) } });
    f.deps.root = path.join(base, "a $(x) 'b'");
    fs.mkdirSync(f.deps.root);

    await expectRefusal(f, `sudo mv '${path.join(base, "a $(x) '\\''b'\\''")}' /opt/aegis`);
  });

  it.each(unsafe)(
    'refuses when the folder above an external data folder %s',
    async (_name, stat) => {
      const parent = path.join(base, 'theirs');
      fs.mkdirSync(parent);
      conf(`DSM_DATA_DIR=${path.join(parent, 'new', 'data')}\n`);

      await expectRefusal(
        fake({ stats: { [parent]: stat } }),
        `${parent} must be owned by root`,
        'Set DSM_DATA_DIR',
        '/opt/aegis-data',
      );
    },
  );

  it('has no rule for the folders between the package and a data folder inside it', async () => {
    const between = path.join(root, 'var');
    fs.mkdirSync(between);
    conf(`DSM_DATA_DIR=${path.join(between, 'data')}\n`);
    const f = fake({
      stats: { [root]: dir(0o755, 1000, 1000), [between]: dir(0o777, 1001, 1001) },
    });

    expect(await installService(f.deps)).toBe(0);
  });
});

describe('the package and data folders themselves (AC-5)', () => {
  const dir = (mode: number, uid = 0, gid = 0) => ({ mode: 0o40000 | mode, uid, gid });
  const env = { SUDO_USER: 'aegis', SUDO_UID: '1002' };

  /** An existing data folder outside the package, and the folder under test. */
  function prepare(which: 'package' | 'data') {
    const data = path.join(base, 'data');
    fs.mkdirSync(data);
    conf(`DSM_DATA_DIR=${data}\n`);
    return which === 'data' ? data : root;
  }

  describe.each(['package', 'data'] as const)('the %s folder', which => {
    it.each([
      ['root', 0],
      ['the service account', 1000],
      ['the sudo caller', 1002],
    ])('is taken over from %s', async (_name, uid) => {
      const folder = prepare(which);
      const f = fake({ env, stats: { [folder]: dir(0o755, uid, uid) } });

      expect(await installService(f.deps, 'aegis')).toBe(0);
    });

    it.each([
      ['a third account', env],
      ['an account that is no sudo caller', { SUDO_USER: 'aegis' }],
    ])('is refused when owned by %s', async (_name, shell) => {
      const folder = prepare(which);
      const f = fake({ env: shell, stats: { [folder]: dir(0o755, 1002, 1002) } });
      if ('SUDO_UID' in shell) f.deps.env = { ...shell, SUDO_UID: '1003' };

      await expectRefusal(f, `${folder} is owned by another account`, `sudo chown root ${folder}`);
    });

    it.each([
      ['anyone', dir(0o757)],
      ['anyone, sticky or not', dir(0o1777)],
      ['a shared group', dir(0o775, 0, 50)],
    ])('is refused when writable by %s', async (_name, stat) => {
      const folder = prepare(which);
      const f = fake({
        stats: { [folder]: stat },
        groups: { 50: 'staff:x:50:', 1000: 'aegis:x:1000:' },
      });

      await expectRefusal(f, `${folder} can be written by others`, `sudo chmod go-w ${folder}`);
    });

    it.each([
      ['the root group', dir(0o775), 'aegis:x:1000:'],
      ['the private group of the account', dir(0o775, 0, 1000), 'aegis:x:1000:'],
      ['a group that lists the account itself', dir(0o775, 0, 1000), 'aegis:x:1000:aegis'],
    ])('may be writable by %s', async (_name, stat, group) => {
      const folder = prepare(which);
      const f = fake({ stats: { [folder]: stat }, groups: { 1000: group } });

      expect(await installService(f.deps)).toBe(0);
    });
  });
});

describe('a group that is not private (AC-5)', () => {
  const writable = { mode: 0o40775, uid: 0, gid: 1000 };
  const primaryElsewhere = {
    aegis: passwd('aegis', 1000),
    bob: 'bob:x:1005:1000::/home/bob:/bin/bash',
  };

  it.each<[string, Fake]>([
    ['has another name', { groups: { 1000: 'team:x:1000:' } }],
    ['has a second member', { groups: { 1000: 'aegis:x:1000:aegis,other' } }],
    ['is the primary group of another account', { accounts: primaryElsewhere }],
    ['cannot be looked up', { code: line => (line.startsWith('getent group') ? 2 : undefined) }],
  ])('may not write the package folder when it %s', async (_name, options) => {
    const f = fake({ ...options, stats: { [root]: writable } });

    await expectRefusal(f, `${root} can be written by others`);
  });

  it.each<[string, Fake]>([
    ['named otherwise', { groups: { 1000: 'users:x:1000:' } }],
    ['the primary group of another account', { accounts: primaryElsewhere }],
  ])('refuses a settings file with the group of the account %s', async (_name, options) => {
    conf('PORT=8123\n');

    await expectRefusal(fake(options), path.join(root, 'aegis.conf'), 'group');
  });

  it('is accepted without a settings file and without group write', async () => {
    expect(await installService(fake({ accounts: primaryElsewhere }).deps)).toBe(0);
  });
});

describe('reaching the folders (AC-5)', () => {
  it('refuses when the account cannot pass the folders above the package', async () => {
    const f = fake({ code: line => (line.startsWith('runuser') ? 1 : undefined) });

    await expectRefusal(f, `The account aegis cannot reach ${base}.`);
  });

  it('refuses when the account cannot pass the folders above an external data folder', async () => {
    const parent = path.join(base, 'locked');
    fs.mkdirSync(parent);
    conf(`DSM_DATA_DIR=${path.join(parent, 'data')}\n`);
    const f = fake({ code: line => (line.endsWith(`-x ${parent}`) ? 1 : undefined) });

    await expectRefusal(f, `cannot reach ${parent}`);
  });
});

describe('a permission step that fails (AC-6)', () => {
  it.each([
    ['owning a top folder', 'chown -h root:root', 'chown'],
    ['closing the package folder', 'chmod 0755', 'chmod'],
    ['closing the data folder', 'chmod 0700', 'chmod'],
    ['taking the trees', 'chown -R -h root:root', 'chown'],
    ['freezing the trees', 'chmod -R go-w', 'chmod'],
    ['checking the frozen trees', '-print -quit', 'find'],
    ['the program rights', '-exec', 'find'],
    ['the data rights', 'chmod -R u+rwX', 'chmod'],
    ['the data owner', 'chown -R -h 1000', 'chown'],
  ])('stops there and registers no service when %s fails', async (_name, part, tool) => {
    const f = fake({ code: line => (line.includes(part) ? 1 : undefined) });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${tool} exit code 1`);
    expect(f.err()).toContain(root);
    expect(path.posix.basename(f.calls.at(-1)?.[0] ?? '')).toBe(tool);
    expect(f.systemctl().map(args => args[0])).toEqual(['show']);
    expect(fs.existsSync(unitPath)).toBe(false);
  });

  it.each<[string, Fake, string]>([
    [
      'the check prints a path',
      { loose: '/pkg/app/x\n' },
      `"/pkg/app/x" is still not root's alone`,
    ],
    [
      'the check fails',
      { code: line => (line.endsWith('-print -quit') ? null : undefined) },
      'find exit code none',
    ],
  ])('changes nothing more when %s (SR-5)', async (_name, options, reason) => {
    conf('PORT=8123\n');
    const f = fake(options);

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(reason);
    // No settings, program, data or systemctl step after it.
    expect(f.lines().at(-1)).toContain('-print -quit');
    expect(f.systemctl().map(args => args[0])).toEqual(['show']);
    expect(fs.existsSync(unitPath)).toBe(false);
  });

  it('shows a name the account chose without its control characters', async () => {
    const f = fake({ loose: '/pkg/\u001b[2J\n' });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('\\u001b[2J');
    expect(f.err()).not.toContain('\u001b');
  });

  it('has hidden the settings file already when a data step fails', async () => {
    conf('PORT=8123\n');
    const f = fake({ code: line => (line.startsWith('chmod -R u+rwX') ? null : undefined) });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('exit code none');
    expect(f.lines()).toContain(`/usr/bin/chmod 0640 ${path.join(root, 'aegis.conf')}`);
  });

  it('goes no further when the settings file cannot be hidden', async () => {
    conf('PORT=8123\n');
    const f = fake({ code: line => (line.startsWith('chown root:1000') ? 1 : undefined) });

    expect(await installService(f.deps)).toBe(1);

    expect(f.lines().at(-1)).toContain('chown root:1000');
    expect(fs.existsSync(unitPath)).toBe(false);
  });

  it('reports a top folder that cannot be made', async () => {
    const data = path.join(base, 'data');
    const f = fake();
    const run = f.deps.run;
    // A file takes the name of the folder's parent between the checks and the apply steps.
    f.deps.run = async (command, args) => {
      if (args[0] === '0755') fs.writeFileSync(data, '');
      return run(command, args);
    };
    conf(`DSM_DATA_DIR=${path.join(data, 'sub')}\n`);

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toMatch(/ENOTDIR|ENOENT/);
    expect(fs.existsSync(unitPath)).toBe(false);
  });
});

describe('the unit file (AC-7, AC-9, NFR-1)', () => {
  it('keeps the game servers, runs as the account and restarts without limit', () => {
    expect(unitText('/opt/aegis', 'svc')).toBe(
      [
        '# Written by `aegis service install`.',
        '# Package folder: /opt/aegis',
        '[Unit]',
        'Description=Aegis',
        'Wants=network-online.target',
        'After=network-online.target',
        'StartLimitIntervalSec=0',
        '',
        '[Service]',
        'Type=exec',
        'User=svc',
        'ExecStart=/bin/sh "/opt/aegis/bin/aegis.sh"',
        'Restart=on-failure',
        'RestartSec=10',
        'TimeoutStopSec=30',
        'KillMode=process',
        'OOMPolicy=continue',
        '',
        '[Install]',
        'WantedBy=multi-user.target',
        '',
      ].join('\n'),
    );
  });

  it.each([
    ['spaces, ampersand and parentheses', '/o p/a & (b)', '/o p/a & (b)'],
    ['a percent sign', '/50% %h', '/50%% %%h'],
    ['variables', '/$HOME/${X}/$(id)', '/$$HOME/$${X}/$$(id)'],
    ['double quotes', '/a "b"', '/a \\"b\\"'],
    ['a single quote', "/it's", "/it's"],
    ['backslashes', '/a\\n', '/a\\\\n'],
  ])('passes a path with %s to systemd literally', (_name, value, quoted) => {
    expect(execArgument(value)).toBe(quoted);
    expect(unitText(value, 'svc')).toContain(`\nExecStart=/bin/sh "${quoted}/bin/aegis.sh"\n`);
  });

  it('holds no setting of the config file', async () => {
    conf('PORT=8123\nSESSION_SECRET=secret-marker-secret-marker-secret-marker\n');
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    expect(fs.readFileSync(unitPath, 'utf8')).not.toMatch(/secret-marker|8123|Environment/);
    expect(f.out() + f.err() + f.lines().join('\n')).not.toContain('secret-marker');
  });
});

describe('a service that does not become healthy (AC-8)', () => {
  /** Installed and enabled, not running, and the operator is told where to look. */
  function expectStopped(f: ReturnType<typeof fake>) {
    expect(fs.existsSync(unitPath)).toBe(true);
    expect(f.systemctl()).toContainEqual(['enable', 'aegis.service']);
    expect(f.systemctl().flat()).not.toContain('disable');
    expect(f.err()).toContain('installed but not running');
    expect(f.err()).toContain('journalctl -u aegis');
    expect(f.out()).not.toContain('installed and running');
  }

  it('does not start when the port is taken', async () => {
    const f = fake({ portFree: false });

    expect(await installService(f.deps)).toBe(1);

    expectStopped(f);
    expect(f.err()).toContain('port 5000 is in use');
    expect(f.systemctl().map(args => args[0])).not.toContain('start');
  });

  it('stops a service that does not answer within 60 s', async () => {
    const f = fake({ health: () => Promise.reject(new Error('refused')) });

    expect(await installService(f.deps)).toBe(1);

    expectStopped(f);
    expect(f.deps.now()).toBe(60_000);
    expect(f.systemctl().at(-1)).toEqual(['stop', 'aegis.service']);
  });

  it('stops a service that systemd cannot start, without waiting', async () => {
    const f = fake({ code: line => (line.startsWith('systemctl start') ? 1 : undefined) });

    expect(await installService(f.deps)).toBe(1);

    expectStopped(f);
    expect(f.urls).toEqual([]);
    expect(f.systemctl().at(-1)).toEqual(['stop', 'aegis.service']);
  });

  it.each([
    { step: 'daemon-reload', code: 1, message: 'exit code 1', next: 'was removed', kept: false },
    {
      step: 'enable',
      code: null,
      message: 'exit code none',
      next: 'service uninstall',
      kept: true,
    },
  ])('names "$step" when registering fails', async ({ step, code, message, next, kept }) => {
    const f = fake({
      code: line => (line.startsWith(`systemctl ${step}`) ? code : undefined),
    });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`"systemctl ${step}" (${message})`);
    expect(f.err()).toContain(next);
    expect(fs.existsSync(unitPath)).toBe(kept);
    expect(f.systemctl().at(-1)?.[0]).toBe(step);
  });

  it('does not overwrite a unit file that systemd does not know yet', async () => {
    fs.writeFileSync(unitPath, 'someone else');
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(fs.readFileSync(unitPath, 'utf8')).toBe('someone else');
    expect(f.err()).toContain('EEXIST');
  });
});

describe('uninstall (AC-11)', () => {
  const installed = () => fake({ loadState: 'loaded', fragment: unitPath });

  beforeEach(() => fs.writeFileSync(unitPath, unitText(root, 'aegis')));

  it('disables and stops the service, removes the unit and reloads', async () => {
    conf('PORT=8123\n');
    fs.mkdirSync(dataDir());
    const f = installed();

    expect(await uninstallService(f.deps)).toBe(0);

    expect(f.systemctl().slice(1)).toEqual([
      ['disable', '--now', 'aegis.service'],
      ['daemon-reload'],
      ['reset-failed', 'aegis.service'],
    ]);
    expect(f.changes().every(line => line.startsWith('/usr/bin/systemctl'))).toBe(true);
    expect(fs.existsSync(unitPath)).toBe(false);
    expect(fs.existsSync(dataDir())).toBe(true);
    expect(fs.existsSync(path.join(root, 'aegis.conf'))).toBe(true);
    expect(f.out()).toContain('Data, settings, ownership and permissions stay.');
  });

  it('lets a following install succeed', async () => {
    expect(await uninstallService(installed().deps)).toBe(0);

    expect(await installService(fake().deps)).toBe(0);
  });

  it('succeeds when there was no failed state to reset', async () => {
    const f = fake({
      loadState: 'loaded',
      fragment: unitPath,
      code: line => (line.includes('reset-failed') ? 1 : undefined),
    });

    expect(await uninstallService(f.deps)).toBe(0);
  });

  it.each([
    ['disable', 1, 'exit code 1', true],
    ['disable', null, 'exit code none', true],
    ['daemon-reload', 1, 'exit code 1', false],
    ['daemon-reload', null, 'exit code none', false],
  ])('fails when "%s" exits with %s', async (step, code, message, kept) => {
    const f = fake({
      loadState: 'loaded',
      fragment: unitPath,
      code: line => (line.startsWith(`systemctl ${step}`) ? code : undefined),
    });

    expect(await uninstallService(f.deps)).toBe(1);

    expect(f.err()).toContain(`"${step}" (${message})`);
    expect(fs.existsSync(unitPath)).toBe(kept);
    expect(f.out()).toBe('');
  });
});

describe('uninstall of a unit that is not this one (AC-12)', () => {
  async function expectUntouched(f: ReturnType<typeof fake>) {
    const before = fs.existsSync(unitPath) ? fs.readFileSync(unitPath, 'utf8') : undefined;

    expect(await uninstallService(f.deps)).toBe(1);

    expect(f.changes()).toEqual([]);
    expect(fs.existsSync(unitPath) ? fs.readFileSync(unitPath, 'utf8') : undefined).toBe(before);
    expect(f.out()).toBe('');
  }

  it('says that Aegis is not installed', async () => {
    const f = fake();

    await expectUntouched(f);

    expect(f.err()).toContain('not installed');
  });

  it('names the folder of another package and how to remove it by hand', async () => {
    const other = path.join(base, 'pkg-2');
    fs.writeFileSync(unitPath, unitText(other, 'aegis'));
    const f = fake({ loadState: 'loaded', fragment: unitPath });

    await expectUntouched(f);

    expect(f.err()).toContain(unitPath);
    expect(f.err()).toContain(`# Package folder: ${other}`);
    expect(f.err()).toContain('sudo systemctl disable --now aegis');
    expect(f.err()).toContain('sudo systemctl daemon-reload');
  });

  it.each([
    ['was not written by Aegis', () => 'Environment=TOKEN=secret-marker\n'],
    ['lost its first line', () => unitText(root, 'aegis').replace(/^.*\n/, '')],
    [
      'starts something else',
      () => unitText(root, 'aegis').replace(/ExecStart=.*/, 'ExecStart=/bin/other secret-marker'),
    ],
  ])('leaves a unit that %s, showing none of its content', async (_name, text) => {
    fs.writeFileSync(unitPath, text());
    const f = fake({ loadState: 'loaded', fragment: unitPath });

    await expectUntouched(f);

    expect(f.err()).toContain(unitPath);
    expect(f.err()).not.toContain('secret-marker');
  });

  it('leaves a unit that systemd reads from another place, and names it', async () => {
    fs.writeFileSync(unitPath, unitText(root, 'aegis'));
    const elsewhere = path.join(base, 'elsewhere.service');
    const f = fake({ loadState: 'loaded', fragment: elsewhere });

    await expectUntouched(f);

    expect(f.err()).toContain(elsewhere);
  });

  it('names the unit path when systemd gives none and no file is there', async () => {
    const f = fake({ loadState: 'masked' });

    await expectUntouched(f);

    expect(f.err()).toContain(unitPath);
  });
});

describe('the dependencies of the machine', () => {
  it('uses the systemd paths and reads owner and mode of a file', async () => {
    const host = linuxHostDeps();

    expect(host.unitPath).toBe('/etc/systemd/system/aegis.service');
    expect(host.systemdDir).toBe('/run/systemd/system');
    const real = fs.statSync(root);
    await expect(host.stat(root)).resolves.toEqual({
      uid: real.uid,
      gid: real.gid,
      mode: real.mode,
    });
  });

  it.each([
    ['the user id of the process', () => 1234, 1234],
    ['-1 where there are no user ids', undefined, -1],
  ])('takes %s', (_name, getuid, uid) => {
    const original = Object.getOwnPropertyDescriptor(process, 'getuid');
    Object.defineProperty(process, 'getuid', { value: getuid, configurable: true });
    try {
      expect(linuxHostDeps().uid).toBe(uid);
    } finally {
      if (original) Object.defineProperty(process, 'getuid', original);
      else Reflect.deleteProperty(process, 'getuid');
    }
  });
});
