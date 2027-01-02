import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as database from '@aegis/database';
import { initDatabase, sessions, users, verifyPassword } from '@aegis/database';

import { DEFAULT_TEST_PASSWORD, insertUser, type InsertUserOptions } from '../__fixtures__/users';
import { buildApp } from '../app/app';
import { dataPaths } from '../config/data-dir';
import { loadEnv } from '../config/env';

import { runCli } from './run-cli';

// Passes through to the real opener; a test replaces it for failures a temp folder cannot produce.
vi.mock('@aegis/database', async importOriginal => {
  const actual = await importOriginal<typeof database>();
  return { ...actual, openExistingDatabase: vi.fn(actual.openExistingDatabase) };
});

const NOT_FOUND = 'No root or admin account has that username. Nothing was changed.';
const SETUP_PENDING = 'First-time setup is not finished. Start Aegis and follow it.';

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-cli-'));
  file = dataPaths(dir).database;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function run(
  args: string[],
  env: Record<string, string | undefined> = { DSM_DATA_DIR: dir },
  root?: string,
) {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCli(args, { env, root, out: l => out.push(l), err: l => err.push(l) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const open = () => initDatabase({ dbPath: file, vaultKeyDir: dir });
/** Runs `act` on the database through its own connection, then closes it. */
function onDb<T>(act: (dbi: database.DatabaseInstance) => T): T {
  const dbi = open();
  try {
    return act(dbi);
  } finally {
    dbi.close();
  }
}
/** A database with one account and one session of it. */
function seed(options: InsertUserOptions = { role: 'root', username: 'owner' }) {
  onDb(dbi => {
    const { id } = insertUser(dbi, options);
    dbi.db
      .insert(sessions)
      .values({
        id: 's1',
        userId: id,
        lastActiveAt: new Date(),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      })
      .run();
  });
}
/** Raw read, so a test can look at a database whose schema was altered. */
function read(sql: string): unknown[] {
  const sqlite = new Database(file);
  try {
    return sqlite.prepare(sql).all();
  } finally {
    sqlite.close();
  }
}
const alter = (sql: string) => {
  const sqlite = new Database(file);
  sqlite.exec(sql);
  sqlite.close();
};
const state = () => ({
  users: read('SELECT * FROM users'),
  sessions: read('SELECT * FROM sessions'),
});
const printedPassword = (out: string) => /^Temporary password: (\S+)$/m.exec(out)?.[1] ?? '';

describe('usage (AC-7)', () => {
  it.each([['help'], ['--help']])('prints usage and exits 0 for %s', arg => {
    const result = run([arg]);

    expect(result).toMatchObject({ code: 0, err: '' });
    expect(result.out).toContain('Usage: aegis [command]');
    expect(result.out).toContain('reset-password <username>');
  });

  it.each([
    ['no username', ['reset-password']],
    ['a password argument', ['reset-password', 'owner', 'Secret-Marker-1!']],
    ['an option as the username', ['reset-password', '--Secret-Marker-1!']],
    ['an unknown command', ['Secret-Marker-1!']],
    ['an unknown command with a value', ['frobnicate', 'Secret-Marker-1!']],
    ['an unknown option', ['--Secret-Marker-1!']],
    ['help with an extra value', ['help', 'Secret-Marker-1!']],
    ['no arguments at all', []],
  ])('exits 2 with usage on stderr for %s, echoing and changing nothing', (_name, args) => {
    seed();
    const before = state();

    const result = run(args);

    expect(result).toMatchObject({ code: 2, out: '' });
    expect(result.err).toContain('Usage: aegis [command]');
    expect(result.err).not.toContain('Secret-Marker');
    expect(state()).toEqual(before);
    expect(database.openExistingDatabase).not.toHaveBeenCalled();
  });

  it('writes to the process streams and reads the process environment by default', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    vi.stubEnv('DSM_DATA_DIR', dir);

    expect(runCli(['help'])).toBe(0);
    expect(runCli(['reset-password', 'owner'])).toBe(1);

    expect(out).toHaveBeenCalledWith(expect.stringMatching(/^Usage: aegis[\s\S]*\n$/));
    expect(err).toHaveBeenCalledWith(expect.stringContaining(`No Aegis database in ${dir}.`));
  });
});

describe('a successful reset', () => {
  it.each(['root', 'admin'] as const)(
    'prints the new password of a %s account once and saves it (AC-1, AC-2)',
    role => {
      seed({ role, username: 'Owner' });

      const result = run(['reset-password', 'owner']);

      const password = printedPassword(result.out);
      expect(result).toMatchObject({ code: 0, err: '' });
      expect(result.out.split('\n')).toEqual([
        'Password reset for Owner.',
        `Temporary password: ${password}`,
        'All sessions of this account are ended. Sign in with this password and choose a new one.',
      ]);
      const [user] = onDb(dbi => dbi.db.select().from(users).all());
      expect(user.mustChangePassword).toBe(true);
      expect(verifyPassword(password, user.passwordHash)).toBe(true);
      expect(verifyPassword(DEFAULT_TEST_PASSWORD, user.passwordHash)).toBe(false);
      expect(state().sessions).toEqual([]);
    },
  );

  it('warns that a disabled account cannot sign in (AC-4)', () => {
    seed({ username: 'gone', disabled: true });

    const result = run(['reset-password', 'gone']);

    expect(result.code).toBe(0);
    expect(result.out).toContain(
      'Warning: this account is disabled. It cannot sign in until root enables it.',
    );
  });

  it('records one system audit entry without the password (AC-12)', () => {
    seed();

    const result = run(['reset-password', 'OWNER']);

    const entries = read('SELECT * FROM audit_log');
    expect(entries).toEqual([
      expect.objectContaining({
        action: 'operatorResetPassword',
        actor_type: 'system',
        actor: null,
        target: 'owner',
      }),
    ]);
    expect(JSON.stringify(entries)).not.toContain(printedPassword(result.out));
  });

  it('succeeds with a warning when the audit entry cannot be written (AC-12)', () => {
    seed();
    alter('DROP TABLE audit_log');

    const result = run(['reset-password', 'owner']);

    expect(result.code).toBe(0);
    expect(result.err).toBe('Warning: the audit log entry was not written.');
    expect(printedPassword(result.out)).toHaveLength(16);
    expect(state().sessions).toEqual([]);
  });

  it('stays a success when closing the database fails', async () => {
    seed();
    const actual = await vi.importActual<typeof database>('@aegis/database');
    vi.mocked(database.openExistingDatabase).mockImplementationOnce(path_ => {
      const instance = actual.openExistingDatabase(path_);
      return {
        ...instance,
        close: () => {
          instance.close();
          throw new Error('close failed');
        },
      };
    });

    const result = run(['reset-password', 'owner']);

    expect(result).toMatchObject({ code: 0, err: '' });
  });

  it('refuses the old sessions of a running server and forces a password change (AC-1, AC-3)', async () => {
    const dbi = open();
    const owner = insertUser(dbi, { role: 'root', username: 'owner' });
    const app = buildApp({
      config: loadEnv({
        DSM_DATA_DIR: dir,
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db: dbi,
      skipLifecycleReconcile: true,
    });
    try {
      await app.ready();
      const login = (password: string) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { usernameOrEmail: 'owner', password },
        });
      const get = (url: string, token: string) =>
        app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      const old = (await login(owner.password)).json();
      expect((await get('/api/v1/auth/me', old.accessToken)).statusCode).toBe(200);

      const password = printedPassword(run(['reset-password', 'owner']).out);

      expect((await get('/api/v1/auth/me', old.accessToken)).statusCode).toBe(401);
      const refresh = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        payload: { refreshToken: old.refreshToken },
      });
      expect(refresh.statusCode).toBe(401);
      expect((await login(owner.password)).statusCode).toBe(401);
      const fresh = await login(password);
      expect(fresh.statusCode).toBe(200);
      const refused = await get('/api/v1/servers', fresh.json().accessToken);
      expect(refused.json().errorCode).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
    } finally {
      await app.close();
      dbi.close();
    }
  }, 30_000);
});

describe('refusals', () => {
  it('refuses an unknown name without echoing it or printing a password (AC-6)', () => {
    seed();
    const before = state();

    const result = run(['reset-password', 'Typed-Marker']);

    expect(result).toEqual({ code: 1, out: '', err: NOT_FOUND });
    expect(state()).toEqual(before);
    expect(read('SELECT * FROM audit_log')).toEqual([]);
  });

  it('points to first-time setup when there is no root (AC-6)', () => {
    onDb(() => undefined);

    const result = run(['reset-password', 'owner']);

    expect(result).toEqual({ code: 1, out: '', err: `${NOT_FOUND}\n${SETUP_PENDING}` });
  });

  it('names the data folder and creates nothing when there is no database (AC-9)', () => {
    const result = run(['reset-password', 'owner']);

    expect(result).toEqual({
      code: 1,
      out: '',
      err: `No Aegis database in ${dir}. Set DSM_DATA_DIR to the data folder of the server, or start Aegis once.`,
    });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('creates no file beside an existing database (NFR-5)', () => {
    seed();
    const list = () =>
      (fs.readdirSync(dir, { recursive: true }) as string[])
        .filter(name => !/-(wal|shm)$/.test(name))
        .sort();
    const before = list();

    run(['reset-password', 'owner']);

    expect(list()).toEqual(before);
  });

  it('reports an unusable environment (NFR-4)', () => {
    const result = run(['reset-password', 'owner'], { DATABASE_PATH: 'x' });

    expect(result).toMatchObject({ code: 1, out: '' });
    expect(result.err).toContain('DATABASE_PATH is no longer supported.');
  });

  it.each([
    [
      'older',
      'DELETE FROM _dsm_migrations WHERE id = (SELECT MAX(id) FROM _dsm_migrations)',
      'The database is older than this version of Aegis. Start Aegis once, then run this command again. Nothing was changed.',
    ],
    [
      'newer',
      "INSERT INTO _dsm_migrations (id, name, applied_at) VALUES ('9999_future', 'x', 1)",
      'The database is from a newer version of Aegis. Run this command from that version. Nothing was changed.',
    ],
  ])('refuses a database that is %s and leaves it as it is (AC-10)', (_name, sql, message) => {
    seed();
    alter(sql);
    const snapshot = () => ({ ...state(), applied: read('SELECT * FROM _dsm_migrations') });
    const before = snapshot();

    const result = run(['reset-password', 'owner']);

    expect(result).toEqual({ code: 1, out: '', err: message });
    expect(snapshot()).toEqual(before);
  });
});

describe('a database that cannot be written (AC-11)', () => {
  it('gives up after the wait while another writer holds the database', () => {
    seed();
    const before = state();
    const writer = new Database(file);
    writer.exec('BEGIN IMMEDIATE');
    let result;
    try {
      result = run(['reset-password', 'owner']);
    } finally {
      writer.exec('ROLLBACK');
      writer.close();
    }

    expect(result).toEqual({
      code: 1,
      out: '',
      err: 'The database is in use by another process. Try again. Nothing was changed.',
    });
    expect(state()).toEqual(before);
  }, 30_000);

  // Root ignores file permissions.
  it.skipIf(process.getuid?.() === 0)('names the data folder of a read-only database', () => {
    seed();
    const before = state();
    // eslint-disable-next-line sonarjs/file-permissions -- the test needs a database the command cannot write
    fs.chmodSync(file, 0o444);
    let result;
    try {
      result = run(['reset-password', 'owner']);
    } finally {
      // eslint-disable-next-line sonarjs/file-permissions -- gives write access back so the temp folder can be removed
      fs.chmodSync(file, 0o644);
    }

    expect(result).toEqual({
      code: 1,
      out: '',
      err: `The database cannot be written. Run this command as the account that owns ${dir}. Nothing was changed.`,
    });
    expect(state()).toEqual(before);
  });

  it('points to the backups when the file is not a database', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'not a database '.repeat(100));

    const result = run(['reset-password', 'owner']);

    expect(result).toEqual({
      code: 1,
      out: '',
      err: `The database is damaged. Restore a copy from ${dataPaths(dir).databaseBackups}. Nothing was changed.`,
    });
  });

  it.each([
    ['SQLITE_LOCKED', 'in use by another process'],
    ['SQLITE_CANTOPEN', 'cannot be written'],
    ['SQLITE_PERM', 'cannot be written'],
    ['SQLITE_CORRUPT_VTAB', 'is damaged'],
    ['ERR_DLOPEN_FAILED', 'cannot load the SQLite native module'],
  ])('explains %s', (code, message) => {
    seed();
    vi.mocked(database.openExistingDatabase).mockImplementationOnce(() => {
      throw Object.assign(new Error('boom'), { code });
    });

    const result = run(['reset-password', 'owner']);

    expect(result).toMatchObject({ code: 1, out: '' });
    expect(result.err).toContain(message);
  });

  it('reports a thrown value that is not an error', () => {
    seed();
    vi.mocked(database.openExistingDatabase).mockImplementationOnce(() => {
      throw 'odd failure';
    });

    const result = run(['reset-password', 'owner']);

    expect(result).toEqual({ code: 1, out: '', err: 'The password was not reset: odd failure' });
  });

  it.each([
    ['update', 'BEFORE UPDATE ON users'],
    ['session removal', 'BEFORE DELETE ON sessions'],
  ])(
    'keeps password and sessions, and shows no hash, when the %s fails (NFR-2, NFR-3)',
    (_name, event) => {
      seed();
      alter(`CREATE TRIGGER fail ${event} BEGIN SELECT RAISE(ABORT, 'refused by test'); END`);
      const before = state();

      const result = run(['reset-password', 'owner']);

      expect(result).toEqual({
        code: 1,
        out: '',
        err: 'The password was not reset: refused by test',
      });
      expect(state()).toEqual(before);
    },
  );
});

describe('the service commands (DSM-00273 AC-3)', () => {
  const PACKAGE = { AEGIS_PACKAGE: '1' };

  /** A shell without elevation, so a command ends at its first step. */
  async function service(
    args: string[],
    io: { platform?: NodeJS.Platform; env?: Record<string, string | undefined> } = {},
  ) {
    const err: string[] = [];
    const commands: string[] = [];
    const code = await runCli(args, {
      platform: io.platform ?? 'win32',
      env: io.env ?? PACKAGE,
      out: () => undefined,
      err: line => err.push(line),
      host: {
        run: async command => {
          commands.push(command);
          return { code: 1, stdout: '' };
        },
      },
    });
    return { code, err: err.join('\n'), commands };
  }

  it('lists both commands in help', () => {
    const { out } = run(['help']);

    expect(out).toContain('service install');
    expect(out).toContain('service uninstall');
  });

  it.each([
    ['no sub-command', ['service']],
    ['an unknown sub-command', ['service', 'start']],
    ['an extra argument', ['service', 'install', 'now']],
    ['an extra argument to uninstall', ['service', 'uninstall', 'now']],
  ])('exits 2 with usage for %s', async (_name, args) => {
    const result = await service(args);

    expect(result.code).toBe(2);
    expect(result.err).toContain('Usage: aegis');
    expect(result.commands).toEqual([]);
  });

  it.each(['install', 'uninstall'])('%s runs in a Windows package', async action => {
    const result = await service(['service', action]);

    expect(result.code).toBe(1);
    expect(result.err).toContain('administrator shell');
    expect(result.commands).toHaveLength(1);
  });

  it.each([
    ['win32', 'Windows'],
    ['linux', 'Linux'],
  ] as const)('needs a package on %s', async (platform, name) => {
    for (const action of ['install', 'uninstall']) {
      const result = await service(['service', action], { platform, env: {} });

      expect(result).toEqual({
        code: 1,
        err: `\`service\` needs the ${name} package.`,
        commands: [],
      });
    }
  });

  it.each(['install', 'uninstall'])('%s needs Windows or Linux', async action => {
    const result = await service(['service', action], { platform: 'darwin' });

    expect(result).toEqual({ code: 1, err: '`service` needs Windows or Linux.', commands: [] });
  });

  it('shows --user in help', () => {
    expect(run(['help']).out).toContain('service install [--user <name>]');
  });

  it.each([
    ['--user without a name', 'linux', ['service', 'install', '--user']],
    ['an empty name', 'linux', ['service', 'install', '--user', '']],
    ['an option as the name', 'linux', ['service', 'install', '--user', '--now']],
    ['--user with uninstall', 'linux', ['service', 'uninstall', '--user', 'svc']],
    ['an unknown option', 'linux', ['service', 'install', '--group', 'svc']],
    ['an argument after the name', 'linux', ['service', 'install', '--user', 'svc', 'now']],
    ['--user on Windows', 'win32', ['service', 'install', '--user', 'svc']],
  ] as const)('exits 2 with usage for %s', async (_name, platform, args) => {
    const result = await service([...args], { platform });

    expect(result.code).toBe(2);
    expect(result.err).toContain('Usage: aegis');
    expect(result.commands).toEqual([]);
  });

  /** The Linux service with a fake host: every command fails, so nothing goes past the account. */
  async function linux(args: string[], uid: number) {
    const err: string[] = [];
    const calls: string[][] = [];
    const code = await runCli(args, {
      platform: 'linux',
      env: { ...PACKAGE, SUDO_USER: 'caller' },
      root: dir,
      out: () => undefined,
      err: line => err.push(line),
      host: {
        uid,
        systemdDir: dir,
        run: async (command, rest) => {
          calls.push([command, ...rest]);
          return { code: 1, stdout: '' };
        },
      },
    });
    return { code, err: err.join('\n'), calls };
  }

  it.each(['install', 'uninstall'])(
    '%s runs the Linux service in a Linux package',
    async action => {
      const result = await linux(['service', action], 1000);

      expect(result).toEqual({ code: 1, err: 'Run this command with sudo.', calls: [] });
    },
  );

  it.each([
    ['the account of --user', ['--user', 'svc'], 'svc'],
    ['the sudo caller without --user', [], 'caller'],
  ])('installs for %s', async (_name, options, account) => {
    const result = await linux(['service', 'install', ...options], 0);

    expect(result.code).toBe(1);
    expect(result.calls).toEqual([['/usr/bin/getent', 'passwd', '--', account]]);
  });

  it('asks systemd about the unit on uninstall', async () => {
    const result = await linux(['service', 'uninstall'], 0);

    expect(result.code).toBe(1);
    expect(result.calls[0]?.slice(0, 2)).toEqual(['/usr/bin/systemctl', 'show']);
  });

  // No package, so that a test run as root can never install anything.
  it.runIf(process.platform !== 'win32')('takes the platform of the process by default', () => {
    expect(run(['service', 'install'], {}).err).toMatch(
      /needs (the Linux package|Windows or Linux)/,
    );
  });

  it.runIf(process.platform === 'win32')('takes the platform of the process by default', () => {
    expect(run(['service', 'install'], {}).err).toContain('needs the Windows package');
  });
});

describe('reset-password in a package (DSM-00273 AC-6)', () => {
  const conf = (text: string) => fs.writeFileSync(path.join(dir, 'aegis.conf'), text);

  it('finds the data folder that aegis.conf names', () => {
    conf('DSM_DATA_DIR=data\n');

    const result = run(['reset-password', 'owner'], { AEGIS_PACKAGE: '1' }, dir);

    expect(result.err).toContain(`No Aegis database in ${path.join(dir, 'data')}.`);
  });

  it('lets the environment override aegis.conf', () => {
    conf('DSM_DATA_DIR=data\n');
    seed();

    const result = run(['reset-password', 'owner'], { AEGIS_PACKAGE: '1', DSM_DATA_DIR: dir }, dir);

    expect(result.code).toBe(0);
  });

  it('uses manager-data of the package without a file', () => {
    const result = run(['reset-password', 'owner'], { AEGIS_PACKAGE: '1' }, dir);

    expect(result.err).toContain(path.join(dir, 'manager-data'));
  });

  it('ignores aegis.conf outside a package', () => {
    conf('DSM_DATA_DIR=data\n');
    seed();

    expect(run(['reset-password', 'owner'], { DSM_DATA_DIR: dir }, dir).code).toBe(0);
  });

  it('exits 1 naming the line of a broken file, without its value', () => {
    conf('PORT=secret-marker\n');

    const result = run(['reset-password', 'owner'], { AEGIS_PACKAGE: '1' }, dir);

    expect(result.code).toBe(1);
    expect(result.err).toContain('line 1: invalid value for PORT');
    expect(result.err).not.toContain('secret-marker');
  });

  it('looks for aegis.conf beside the running package by default', () => {
    const result = run(['reset-password', 'owner'], { AEGIS_PACKAGE: '1', DSM_DATA_DIR: dir });

    expect(result.err).toContain(`No Aegis database in ${dir}.`);
  });
});
