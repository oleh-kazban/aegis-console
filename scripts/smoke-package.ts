// Starts the built package from a copy outside the repository and checks it (DSM-00271/00272).
// Usage: pnpm smoke:package
// Run by plain `node`: erasable TypeScript only, no path aliases.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { packageDir } from './package.ts';

const WINDOWS = process.platform === 'win32';
const TIMEOUT_MS = 60_000;

type Server = { child: ChildProcess; output: () => string; exit: Promise<number | null> };

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function within<T>(promise: Promise<T>, what: string, ms = TIMEOUT_MS): Promise<T> {
  const timeout = new AbortController();
  try {
    return await Promise.race([
      promise,
      sleep(ms, undefined, { signal: timeout.signal }).then(() => {
        throw new Error(`Timed out: ${what}`);
      }),
    ]);
  } finally {
    timeout.abort();
  }
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  check(address && typeof address === 'object', 'No free port.');
  return address.port;
}

/** Only what the OS needs: no DSM_*, no NODE_*, no system Node on PATH. */
async function reducedEnv(tmp: string): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = {};
  const keep = ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'TEMP', 'TMP', 'HOME'];
  for (const name of [...keep, 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  if (WINDOWS) {
    env.PATH = path.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32');
  } else {
    // The launcher needs `dirname`, and nothing else from PATH.
    const bin = path.join(tmp, 'path');
    await mkdir(bin);
    const dirname = ['/usr/bin/dirname', '/bin/dirname'].find(file => existsSync(file));
    check(dirname, 'dirname was not found.');
    await symlink(dirname, path.join(bin, 'dirname'));
    env.PATH = bin;
  }
  // Looked up on the reduced PATH on purpose: it must not be found.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  check(spawnSync('node', ['--version'], { env }).error, 'A system Node is still on PATH.');
  return env;
}

function launch(copy: string, cwd: string, env: NodeJS.ProcessEnv, args: string[] = []): Server {
  // `/s` strips the outer quotes, so the quoted path survives `&` and parentheses.
  // The arguments are fixed words of this script, so they need no quoting.
  const launcher = `"${path.join(copy, 'bin', 'aegis.cmd')}"`;
  const commandLine = [launcher, ...args].join(' ');
  const child = WINDOWS
    ? spawn(env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${commandLine}"`], {
        cwd,
        env,
        windowsVerbatimArguments: true,
      })
    : spawn(path.join(copy, 'bin', 'aegis.sh'), args, { cwd, env });
  let output = '';
  const append = (chunk: Buffer) => (output += chunk.toString());
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => resolve(code));
  });
  return { child, output: () => output, exit };
}

async function stop({ child, exit }: Server): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  // Windows: Node cannot send Ctrl+C, so this ends the smoke's own process tree.
  if (WINDOWS) {
    const system = path.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32');
    spawnSync(path.join(system, 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)]);
  } else child.kill('SIGKILL');
  await within(exit, 'the server to stop');
}

export function checkNotices(packageDir: string): void {
  const file = path.join(packageDir, 'THIRD-PARTY-NOTICES.txt');
  check(
    existsSync(file) && readFileSync(file, 'utf8').trim() !== '',
    'The notices file THIRD-PARTY-NOTICES.txt is missing or empty.',
  );
}

/** `expected` is the content of `scripts/release-key.pub`. */
export function checkReleaseKey(packageDir: string, expected: string): void {
  const file = path.join(packageDir, 'release-key.pub');
  const key = existsSync(file) ? readFileSync(file, 'utf8') : '';
  check(
    key === expected && key.startsWith('-----BEGIN PUBLIC KEY-----'),
    'release-key.pub is missing, is not a public key, or differs from scripts/release-key.pub.',
  );
}

export function checkVersion(healthBody: unknown, expected: string): void {
  const version = (healthBody as { version?: unknown } | null)?.version;
  check(
    version === expected,
    `Health reports version ${String(version)}, package.json has ${expected}.`,
  );
}

async function waitForHealth(server: Server, base: string): Promise<unknown> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    check(server.child.exitCode === null, 'Aegis exited during the start.');
    try {
      const response = await fetch(`${base}/api/v1/health`, { signal: AbortSignal.timeout(5_000) });
      if (response.status === 200) return await response.json();
    } catch {
      // Not listening yet.
    }
    await sleep(250);
  }
  throw new Error('GET /api/v1/health did not return 200.');
}

/** AC-7: the bundled Node loads the packaged terminal module and runs a command in it. */
function checkPty(copy: string, env: NodeJS.ProcessEnv): void {
  const script = `
    const pty = require('node:module').createRequire(process.argv[1])('node-pty');
    const terminal = pty.spawn(process.env.ComSpec, ['/d', '/c', 'echo aegis-pty'], {});
    let output = '';
    terminal.onData(data => {
      output += data;
      if (output.includes('aegis-pty')) process.exit(0);
    });`;
  const result = spawnSync(
    path.join(copy, 'bin', 'node.exe'),
    ['-e', script, path.join(copy, 'app', 'server', 'main.js')],
    { env, encoding: 'utf8', timeout: 30_000 },
  );
  check(result.status === 0, `node-pty did not work: ${result.stderr || result.error?.message}`);
}

type Run = (args: string[]) => Promise<{ code: number | null; output: string }>;

/** The launcher commands, on a package that has never started. */
async function checkCommands(run: Run, data: string): Promise<void> {
  const help = await run(['help']);
  check(help.code === 0 && help.output.includes('Usage: aegis'), `help failed: ${help.output}`);
  check(
    help.output.includes('service install') && help.output.includes('service uninstall'),
    `help does not list the service commands: ${help.output}`,
  );
  // Never `install` or `uninstall`: CI runners are elevated.
  const service = await run(['service', 'frobnicate']);
  check(service.code === 2, `service frobnicate exited with ${service.code}: ${service.output}`);
  const unknown = await run(['frobnicate', 'aegis-marker']);
  check(
    unknown.code !== 0 && !unknown.output.includes('aegis-marker'),
    `An unknown command was accepted or echoed: ${unknown.output}`,
  );
  const reset = await run(['reset-password', 'nobody']);
  check(
    reset.code !== 0 && reset.output.includes(data),
    `reset-password without a database did not name ${data}: ${reset.output}`,
  );
  check((await readdir(data)).length === 0, 'A command wrote into manager-data.');
}

async function smoke(source: string, tmp: string, servers: Server[]): Promise<void> {
  const copy = path.join(tmp, 'aegis pkg (x86) & test');
  const cwd = path.join(tmp, 'cwd');
  // Never the data: a package that ran in place holds a real database and keys.
  const data = path.join(source, 'manager-data');
  await cp(source, copy, { recursive: true, filter: file => file !== data });
  await mkdir(path.join(copy, 'manager-data'));
  await mkdir(cwd);
  const port = await freePort();
  // From the config file only, so a start that ignores it does not answer on this port.
  await writeFile(path.join(copy, 'aegis.conf'), `PORT=${port}\nHOST=127.0.0.1\n`);
  const env = await reducedEnv(tmp);
  const base = `http://127.0.0.1:${port}`;

  checkNotices(copy);
  checkReleaseKey(copy, readFileSync(path.resolve(import.meta.dirname, 'release-key.pub'), 'utf8'));
  for (const file of ['aegis-service.exe', 'aegis-service.xml']) {
    check(
      existsSync(path.join(copy, 'service', file)) === WINDOWS,
      `service/${file} belongs in the Windows package only.`,
    );
  }
  const notices = readFileSync(path.join(copy, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
  check(/^WinSW /m.test(notices) === WINDOWS, 'The notices do not match the WinSW in the package.');
  if (WINDOWS) checkPty(copy, env);

  const run: Run = async args => {
    const command = launch(copy, cwd, env, args);
    servers.push(command);
    const code = await within(command.exit, `aegis ${args[0]}`);
    return { code, output: command.output() };
  };
  await checkCommands(run, path.join(copy, 'manager-data'));

  const server = launch(copy, cwd, env);
  servers.push(server);
  const health = await waitForHealth(server, base);
  const manifest = path.resolve(import.meta.dirname, '../package.json');
  checkVersion(health, (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version);
  const page = await fetch(base, { signal: AbortSignal.timeout(5_000) });
  check(page.status === 200 && (await page.text()).includes('<title>Aegis'), 'No web app at /.');
  for (const file of ['database/manager.sqlite', 'setup-credentials.txt']) {
    check(existsSync(path.join(copy, 'manager-data', file)), `manager-data/${file} is missing.`);
  }
  check((await readdir(cwd)).length === 0, 'The start wrote into the working folder.');

  // Against the live database: the packaged command loads SQLite and reads it.
  const reset = await run(['reset-password', 'nobody']);
  check(
    reset.code !== 0 && reset.output.includes('First-time setup is not finished.'),
    `reset-password on a running Aegis failed: ${reset.output}`,
  );

  const second = launch(copy, cwd, env);
  servers.push(second);
  const code = await within(second.exit, 'the second instance to fail');
  check(
    code !== 0 && second.output().includes('EADDRINUSE'),
    'A second instance on the same port did not fail with EADDRINUSE.',
  );

  if (!WINDOWS) {
    const client = connect(port, '127.0.0.1');
    client.on('error', () => undefined);
    await within(once(client, 'connect'), 'the client to connect');
    client.write('GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
    await within(once(client, 'data'), 'the client to get an answer');
    server.child.kill('SIGTERM');
    const exitCode = await within(server.exit, 'the shutdown on SIGTERM', 20_000);
    client.destroy();
    check(exitCode === 0, `SIGTERM ended Aegis with ${exitCode}.`);
    check(server.output().includes('closed cleanly'), 'Aegis did not close cleanly.');
  }
}

async function main(): Promise<void> {
  const source = packageDir(path.resolve(import.meta.dirname, '..'));
  check(existsSync(source), `No package at ${source}. Run \`pnpm build:package\` first.`);
  const tmp = await mkdtemp(path.join(tmpdir(), 'aegis-smoke-'));
  const servers: Server[] = [];
  try {
    await smoke(source, tmp, servers);
    console.log(`Smoke test passed: ${source}`);
  } catch (error) {
    for (const server of servers) console.error(server.output());
    throw error;
  } finally {
    for (const server of servers) await stop(server);
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
