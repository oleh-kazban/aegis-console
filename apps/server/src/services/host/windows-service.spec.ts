import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hostServiceDeps, type ServiceDeps } from './service-common';
import { installService, uninstallService } from './windows-service';

// Every system tool is a fake: no test runs icacls, PowerShell or WinSW.

let base: string;
let root: string;
let exe: string;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-service-'));
  root = path.join(base, 'aegis pkg (x86) & тест');
  exe = path.join(root, 'service', 'aegis-service.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, 'stub');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

interface Fake {
  env?: Record<string, string | undefined>;
  /** Exit code by step: `fltmc`, `query`, `icacls:<n>`, `install`, `start`, `stopwait`, `uninstall`. */
  codes?: Record<string, number | null>;
  /** The command line the service query prints. */
  installed?: string;
  portFree?: boolean;
  health?: () => Promise<Response>;
}

function fake(options: Fake = {}) {
  const steps: string[] = [];
  const calls: { command: string; args: readonly string[] }[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const urls: string[] = [];
  let icacls = 0;
  let clock = 0;
  const deps: ServiceDeps = {
    root,
    env: options.env ?? {},
    run: async (command, args) => {
      calls.push({ command, args });
      const name = command.split(/[\\/]/).at(-1);
      let step: string;
      if (name === 'fltmc.exe') step = 'fltmc';
      else if (name === 'powershell.exe') step = 'query';
      else if (name === 'icacls.exe') step = `icacls:${++icacls}`;
      else step = args[0] ?? '';
      steps.push(step);
      const stored = options.codes?.[step];
      return {
        code: stored === undefined ? 0 : stored,
        stdout: step === 'query' ? `${options.installed ?? ''}\r\n` : '',
      };
    },
    out: line => out.push(line),
    err: line => err.push(line),
    portFree: async (host, port) => {
      steps.push(`port ${host} ${port}`);
      return options.portFree ?? true;
    },
    fetch: (async (url: string) => {
      urls.push(url);
      return options.health ? options.health() : new Response('ok');
    }) as typeof fetch,
    sleep: async ms => {
      clock += ms;
    },
    now: () => clock,
  };
  return {
    deps,
    steps,
    calls,
    urls,
    advance: (ms: number) => {
      clock += ms;
    },
    out: () => out.join('\n'),
    err: () => err.join('\n'),
  };
}

const conf = (text: string) => fs.writeFileSync(path.join(root, 'aegis.conf'), text);
const icaclsCalls = (f: ReturnType<typeof fake>) =>
  f.calls.filter(call => call.command.endsWith('icacls.exe')).map(call => call.args);
/** The folder itself only. */
const closing = (folder: string) => [
  [folder, '/setowner', '*S-1-5-32-544', '/Q'],
  [folder, '/reset', '/Q'],
  [folder, '/inheritance:r', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'],
];
/** Everything in it. */
const tree = (folder: string) => [
  [folder, '/setowner', '*S-1-5-32-544', '/T', '/Q'],
  [path.join(folder, '*'), '/reset', '/T', '/Q'],
];
/** A directory link that needs no elevation on Windows. */
const link = (target: string, at: string) => fs.symlinkSync(target, at, 'junction');

describe('elevation (AC-2)', () => {
  it.each([
    ['install', installService],
    ['uninstall', uninstallService],
  ])('%s needs an administrator shell and changes nothing without it', async (_name, command) => {
    const f = fake({ codes: { fltmc: 1 } });

    expect(await command(f.deps)).toBe(1);

    expect(f.err()).toContain('administrator shell');
    expect(f.steps).toEqual(['fltmc']);
    expect(fs.readdirSync(root)).toEqual(['service']);
  });

  it.each([
    ['install', installService],
    ['uninstall', uninstallService],
  ])('%s stops when the service query fails', async (_name, command) => {
    const f = fake({ codes: { query: 1 } });

    expect(await command(f.deps)).toBe(1);

    expect(f.err()).toContain('Could not query Windows services (exit code 1).');
    expect(f.steps).toEqual(['fltmc', 'query']);
  });

  it('reports a query that was killed', async () => {
    const f = fake({ codes: { query: null } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('exit code none');
  });

  it('asks Windows for the Aegis service with a fixed script', async () => {
    const f = fake({ codes: { query: 1 } });

    await installService(f.deps);

    const { args } = f.calls[1] as { args: readonly string[] };
    expect(args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command']);
    expect(args[3]).toContain("Win32_Service -Filter 'Name=''Aegis'''");
    expect(args[3]).not.toContain(root);
  });
});

describe('a successful install (AC-1)', () => {
  it('protects the folder, registers the service, then starts it', async () => {
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    expect(f.steps).toEqual([
      'fltmc',
      'query',
      'icacls:1',
      'icacls:2',
      'icacls:3',
      'icacls:4',
      'icacls:5',
      'install',
      'port 0.0.0.0 5000',
      'start',
    ]);
    expect(f.calls.at(-1)).toEqual({ command: exe, args: ['start'] });
  });

  it('shows the name, port, config file, log folder and the full-rights warning', async () => {
    conf('PORT=8123\n');
    const f = fake();

    await installService(f.deps);

    expect(f.out()).toContain('service Aegis is installed and running');
    expect(f.out()).toContain('http://localhost:8123');
    expect(f.out()).toContain(path.join(root, 'aegis.conf'));
    expect(f.out()).toContain(path.join(root, 'logs'));
    expect(f.out()).toContain('DayZ, mods and SteamCMD now run with full rights (LocalSystem).');
    expect(f.err()).toBe('');
    expect(fs.existsSync(path.join(root, 'logs'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'manager-data'))).toBe(true);
  });

  it.each([
    ['0.0.0.0', '127.0.0.1'],
    ['::', '127.0.0.1'],
    ['::1', '[::1]'],
    ['192.0.2.5', '192.0.2.5'],
  ])('checks the health of a service bound to %s at %s', async (host, address) => {
    conf(`PORT=8123\nHOST=${host}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    expect(f.urls).toEqual([`http://${address}:8123/api/v1/health`]);
    expect(f.steps).toContain(`port ${host} 8123`);
  });

  it('waits for a service that answers late', async () => {
    let attempt = 0;
    const f = fake({
      health: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('refused');
        return new Response('', { status: attempt === 2 ? 503 : 200 });
      },
    });

    expect(await installService(f.deps)).toBe(0);

    expect(f.urls).toHaveLength(3);
  });

  it('says installed but not running, without a start, when the port is taken', async () => {
    const f = fake({ portFree: false });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('installed but not running: port 5000 is in use');
    expect(f.err()).toContain(path.join(root, 'logs'));
    expect(f.steps).not.toContain('start');
  });

  it('stops a service that refuses for 60 s and names the log folder', async () => {
    const f = fake({ health: () => Promise.reject(new Error('refused')) });

    expect(await installService(f.deps)).toBe(1);

    // One request a second, up to the deadline.
    expect(f.urls).toHaveLength(60);
    expect(f.deps.now()).toBe(60_000);
    expect(f.steps.slice(-2)).toEqual(['start', 'stopwait']);
    expect(f.err()).toContain('installed but not running');
    expect(f.err()).toContain(path.join(root, 'logs'));
    expect(f.out()).not.toContain('installed and running');
  });

  /** Requests that only their signal ends; the clock moves on by the time it allows. */
  function silent(f: ReturnType<typeof fake>) {
    const caps: number[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      caps.push(ms);
      const controller = new AbortController();
      setImmediate(() => {
        f.advance(ms);
        controller.abort();
      });
      return controller.signal;
    });
    f.deps.fetch = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as typeof fetch;
    return caps;
  }

  it('gives up at the deadline on a health check that never answers', async () => {
    const f = fake();
    const caps = silent(f);

    expect(await installService(f.deps)).toBe(1);

    // 5 s for the request and 1 s of pause, ten times.
    expect(caps).toEqual(Array<number>(10).fill(5_000));
    expect(f.deps.now()).toBe(60_000);
    expect(f.steps.at(-1)).toBe('stopwait');
  });

  it('gives a request no more than the time left', async () => {
    const f = fake();
    const caps = silent(f);
    f.deps.sleep = async () => f.advance(2_500);

    await installService(f.deps);

    // Seven rounds of 7.5 s leave 7.5 s: one more full request, then nothing.
    expect(caps).toEqual(Array<number>(8).fill(5_000));
    caps.length = 0;
    f.deps.sleep = async () => f.advance(52_000);

    await installService(f.deps);

    // 5 s + 52 s leave 3 s.
    expect(caps).toEqual([5_000, 3_000]);
  });

  it('does not wait for a service that fails to start', async () => {
    const f = fake({ codes: { start: 1 } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.urls).toEqual([]);
    expect(f.steps.slice(-2)).toEqual(['start', 'stopwait']);
  });

  it.each([
    [1, 'exit code 1'],
    [null, 'exit code none'],
  ])('fails when registering exits with %s', async (code, message) => {
    const f = fake({ codes: { install: code } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`Registering the service failed (${message}).`);
    expect(f.steps.at(-1)).toBe('install');
  });
});

describe('install refusals (AC-3)', () => {
  it('refuses a second install and names the installed one', async () => {
    const f = fake({ installed: '"D:\\other\\service\\aegis-service.exe"' });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('already installed: "D:\\other\\service\\aegis-service.exe"');
    expect(f.steps).toEqual(['fltmc', 'query']);
    expect(fs.readdirSync(root)).toEqual(['service']);
  });

  it('refuses a package without the service wrapper', async () => {
    fs.rmSync(exe);
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${exe} is missing`);
    expect(f.steps).toEqual(['fltmc', 'query']);
  });

  it('refuses a broken config file, naming the line, and changes nothing', async () => {
    conf('PORT=8123\nNODE_OPTIONS=--secret-marker\n');
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('line 2');
    expect(f.err()).not.toContain('secret-marker');
    expect(f.steps).toEqual(['fltmc', 'query']);
  });

  it('refuses a data folder that is a drive root', async () => {
    const drive = path.parse(root).root;
    conf(`DSM_DATA_DIR=${drive}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('is a drive root');
    expect(f.steps).toEqual(['fltmc', 'query']);
  });

  it('refuses a data folder that contains the package folder', async () => {
    conf(`DSM_DATA_DIR=${base}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('must not contain the package folder');
    expect(f.steps).toEqual(['fltmc', 'query']);
  });
});

describe('settings of the installing shell (AC-5)', () => {
  it('names the variables that the config file lacks, never their values', async () => {
    const f = fake({ env: { PORT: '8765', STEAM_VAULT_KEY: 'secret-marker' } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('PORT, STEAM_VAULT_KEY');
    expect(f.err()).toContain(path.join(root, 'aegis.conf'));
    expect(f.err()).not.toMatch(/8765|secret-marker/);
    expect(f.steps).toEqual(['fltmc', 'query']);
    expect(fs.readdirSync(root)).toEqual(['service']);
  });

  it('refuses a value that differs from the file', async () => {
    conf('PORT=8123\n');
    const f = fake({ env: { PORT: '8124' } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('PORT');
  });

  it('matches a variable name whatever its case', async () => {
    const f = fake({ env: { Port: '8765' } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('PORT');
  });

  it('accepts values that the file repeats, paths included', async () => {
    const data = path.join(root, 'data');
    conf('PORT=8123\nDSM_DATA_DIR=data\n');
    const f = fake({ env: { PORT: ' 8123 ', DSM_DATA_DIR: data } });

    expect(await installService(f.deps)).toBe(0);
  });

  it('ignores blank variables and variables that are no setting', async () => {
    const f = fake({ env: { PORT: '  ', HOST: '', PATH: 'x', NODE_ENV: 'production' } });

    expect(await installService(f.deps)).toBe(0);
  });
});

describe('folder protection (AC-4)', () => {
  it('sets owner and rights on the whole package folder, in order', async () => {
    const f = fake();

    await installService(f.deps);

    expect(icaclsCalls(f)).toEqual([...closing(root), ...tree(root)]);
    expect(f.calls.filter(c => c.command.endsWith('icacls.exe'))[0]?.command).toMatch(
      /\\System32\\icacls\.exe$/,
    );
  });

  it('protects a data folder outside the package too', async () => {
    const data = path.join(base, 'data outside');
    conf(`DSM_DATA_DIR=${data}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(0);

    // Every folder is closed before the first `/T`.
    expect(icaclsCalls(f)).toEqual([
      ...closing(root),
      ...closing(data),
      ...tree(root),
      ...tree(data),
    ]);
  });

  it('never lets icacls go on past a failed item, which would exit 0', async () => {
    conf(`DSM_DATA_DIR=${path.join(base, 'data')}\n`);
    const f = fake();

    await installService(f.deps);

    expect(icaclsCalls(f)).toHaveLength(10);
    expect(icaclsCalls(f).flat()).not.toContain('/C');
  });

  it.each([1, 2, 3, 4, 5])('leaves no service when icacls call %i fails', async n => {
    const f = fake({ codes: { [`icacls:${n}`]: 5 } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`Could not protect ${root} (icacls exit code 5).`);
    expect(f.steps.at(-1)).toBe(`icacls:${n}`);
    expect(f.steps).not.toContain('install');
  });

  it('refuses a link that appears while the folders are closed, before any /T', async () => {
    const data = path.join(base, 'data');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(outside);
    conf(`DSM_DATA_DIR=${data}\n`);
    const f = fake();
    const run = f.deps.run;
    const added = path.join(data, 'mods');
    f.deps.run = async (command, args) => {
      // The last command that closes the data folder itself.
      if (args[0] === data && args[1] === '/inheritance:r') link(outside, added);
      return run(command, args);
    };

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${added} is a link`);
    expect(icaclsCalls(f)).toEqual([...closing(root), ...closing(data)]);
    expect(icaclsCalls(f).flat()).not.toContain('/T');
    expect(f.steps).not.toContain('install');
  });

  it('reports a killed icacls', async () => {
    const f = fake({ codes: { 'icacls:1': null } });

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('exit code none');
  });

  it('refuses a link deep inside the package and runs no icacls', async () => {
    const outside = path.join(base, 'outside');
    fs.mkdirSync(outside);
    fs.mkdirSync(path.join(root, 'a', 'b'), { recursive: true });
    const inside = path.join(root, 'a', 'b', 'mods');
    link(outside, inside);
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${inside} is a link`);
    expect(icaclsCalls(f)).toEqual([]);
    expect(f.steps).not.toContain('install');
  });

  it('checks the data folder for links before it changes the package folder', async () => {
    const data = path.join(base, 'data');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(data);
    fs.mkdirSync(outside);
    link(outside, path.join(data, 'mods'));
    conf(`DSM_DATA_DIR=${data}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain('is a link');
    expect(icaclsCalls(f)).toEqual([]);
  });

  it('refuses a data folder that is itself a link', async () => {
    const outside = path.join(base, 'outside');
    const data = path.join(base, 'data');
    fs.mkdirSync(outside);
    link(outside, data);
    conf(`DSM_DATA_DIR=${data}\n`);
    const f = fake();

    expect(await installService(f.deps)).toBe(1);

    expect(f.err()).toContain(`${data} is a link`);
    expect(icaclsCalls(f)).toEqual([]);
  });
});

describe('uninstall (AC-3, AC-9)', () => {
  it('stops and removes the service of this folder and keeps every file', async () => {
    conf('PORT=8123\n');
    const f = fake({ installed: `"${exe.toUpperCase()}"` });

    expect(await uninstallService(f.deps)).toBe(0);

    expect(f.steps).toEqual(['fltmc', 'query', 'stopwait', 'uninstall']);
    expect(f.calls.slice(2)).toEqual([
      { command: exe, args: ['stopwait'] },
      { command: exe, args: ['uninstall'] },
    ]);
    expect(f.out()).toContain('Data, settings, logs and folder rights stay.');
    expect(fs.existsSync(path.join(root, 'aegis.conf'))).toBe(true);
  });

  it('says so when the service is not installed', async () => {
    const f = fake();

    expect(await uninstallService(f.deps)).toBe(1);

    expect(f.err()).toContain('not installed');
    expect(f.steps).toEqual(['fltmc', 'query']);
  });

  it('names another folder, shows the sc.exe command and changes nothing', async () => {
    const sibling = `${root}-2`;
    const other = `"${path.join(sibling, 'service', 'aegis-service.exe')}"`;
    const f = fake({ installed: other });

    expect(await uninstallService(f.deps)).toBe(1);

    expect(f.err()).toContain(other);
    expect(f.err()).toContain('sc.exe delete Aegis');
    expect(f.steps).toEqual(['fltmc', 'query']);
  });

  it.each([
    ['stopwait', 1, 'exit code 1'],
    ['uninstall', null, 'exit code none'],
  ])('fails when "%s" fails', async (step, code, message) => {
    const f = fake({ installed: exe, codes: { [step]: code } });

    expect(await uninstallService(f.deps)).toBe(1);

    expect(f.err()).toContain(`failed at "${step}" (${message})`);
    expect(f.steps.at(-1)).toBe(step);
    expect(f.out()).toBe('');
  });

  it('reports a thrown value that is not an error', async () => {
    const f = fake();
    f.deps.run = () => Promise.reject('odd failure');

    expect(await uninstallService(f.deps)).toBe(1);

    expect(f.err()).toBe('odd failure');
  });
});

describe('the dependencies of the machine', () => {
  const host = hostServiceDeps();

  it('runs a command with its arguments and reports exit code and output', async () => {
    const script = 'process.stdout.write(process.argv[1]); process.exit(3)';

    await expect(host.run(process.execPath, ['-e', script, 'a & b'])).resolves.toEqual({
      code: 3,
      stdout: 'a & b',
    });
  });

  it('tells a taken port from a free one', async () => {
    const server = createServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };

    await expect(host.portFree('127.0.0.1', port)).resolves.toBe(false);
    await new Promise(resolve => server.close(resolve));
    await expect(host.portFree('127.0.0.1', port)).resolves.toBe(true);
  });

  it('sleeps, tells the time and fetches with the platform', async () => {
    expect(Math.abs(host.now() - Date.now())).toBeLessThan(1_000);
    await expect(host.sleep(1)).resolves.toBeUndefined();
    expect(host.fetch).toBe(fetch);
  });
});
