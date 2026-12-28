import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { insertTestUser } from './__fixtures__/users';
import { decryptVaultSecret, encryptVaultSecret, resolveVaultKey } from './crypto';
import { initDatabase } from './db';
import { pruneCopies } from './db-backup';
import { type DsmMigration, migrations } from './migrations';

// Temporary folders only. A fake migration is pushed in memory and removed after each test.
const SHIPPED = migrations.length;
const NEWEST = migrations[SHIPPED - 1].id;
const COPY = `before-${NEWEST}.sqlite`;
const FAKE_ID = '9001_test_upgrade';
const FUTURE_ID = '9999_from_a_newer_aegis';

let root: string;
let dbPath: string;
let backupDir: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-backup-'));
  dbPath = path.join(root, 'database', 'manager.sqlite');
  backupDir = path.join(root, 'backups', 'database');
});

afterEach(() => {
  vi.restoreAllMocks();
  migrations.splice(SHIPPED);
  fs.rmSync(root, { recursive: true, force: true });
});

const fake = (up: DsmMigration['up'], id = FAKE_ID) => migrations.push({ id, name: id, up });
const addColumn = () => fake(db => void db.exec('ALTER TABLE users ADD COLUMN extra TEXT'));

const open = () => initDatabase({ dbPath, vaultKeyDir: root, backupDir });

/** An up-to-date database with one account. */
function seed(username = 'alice'): void {
  const instance = initDatabase({ dbPath, vaultKeyDir: root });
  insertTestUser(instance.db, { username });
  instance.close();
}

function sql<T>(file: string, use: (db: Database.Database) => T): T {
  const db = new Database(file, { fileMustExist: true });
  try {
    return use(db);
  } finally {
    db.close();
  }
}

/** Schema and every row, to compare two states of a database. */
const dump = (file: string) =>
  sql(file, db => {
    const schema = db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all() as {
      name: string;
    }[];
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .pluck()
      .all() as string[];
    return { schema, rows: tables.map(t => [t, db.prepare(`SELECT * FROM "${t}"`).all()]) };
  });

const usernames = (file: string) =>
  sql(file, db => db.prepare('SELECT username FROM users ORDER BY username').pluck().all());
const appliedIds = (file: string) =>
  sql(file, db => db.prepare('SELECT id FROM _dsm_migrations ORDER BY id').pluck().all());

const listed = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).sort() : []);

/** An operator or earlier-upgrade file whose age is `day` (higher is newer). */
function put(name: string, day: number): void {
  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(backupDir, name);
  fs.writeFileSync(file, name);
  const at = new Date(Date.UTC(2020, 0, day));
  fs.utimesSync(file, at, at);
}

function failureOf(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected the start to fail');
}

describe('copy before an upgrade (AC-1)', () => {
  it('holds the schema and rows from before the upgrade, then applies the migration', () => {
    seed();
    const before = dump(dbPath);
    addColumn();

    const instance = open();
    instance.close();

    const copy = path.join(backupDir, COPY);
    expect(instance.backup).toEqual({ path: copy, warnings: [] });
    expect(listed()).toEqual([COPY]);
    expect(dump(copy)).toEqual(before);
    expect(appliedIds(dbPath)).toContain(FAKE_ID);
  });

  it('includes rows that are committed only in the write-ahead log', () => {
    seed();
    const writer = new Database(dbPath);
    try {
      writer.pragma('wal_autocheckpoint = 0');
      writer
        .prepare(
          "INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('w', 'wal-only', '!', 'admin', 1)",
        )
        .run();
      expect(fs.statSync(`${dbPath}-wal`).size).toBeGreaterThan(0);
      addColumn();

      open().close();
    } finally {
      writer.close();
    }

    expect(usernames(path.join(backupDir, COPY))).toEqual(['alice', 'wal-only']);
    expect(appliedIds(path.join(backupDir, COPY))).not.toContain(FAKE_ID);
  });

  it('works for a data folder with a space, a quote and a non-ASCII letter (NFR-6)', () => {
    const odd = path.join(root, "Jöhn's data folder");
    dbPath = path.join(odd, 'database', 'manager.sqlite');
    backupDir = path.join(odd, 'backups', 'database');
    seed();
    addColumn();

    open().close();

    expect(usernames(path.join(backupDir, COPY))).toEqual(['alice']);
  });

  it.skipIf(process.platform === 'win32')('writes the copy 0600 in a 0700 folder (NFR-1)', () => {
    seed();
    addColumn();

    open().close();

    expect(fs.statSync(backupDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.join(backupDir, COPY)).mode & 0o777).toBe(0o600);
  });

  it('removes the temporary files of a killed earlier start and no other file', () => {
    seed();
    put('before-0029_user_disabled.sqlite.123.tmp', 1);
    put('before-0029_user_disabled.sqlite.123.tmp-journal', 1);
    put('notes.tmp-journal', 1);
    addColumn();

    open().close();

    expect(listed()).toEqual([COPY, 'notes.tmp-journal']);
  });

  it('names every shipped migration so that its copy is recognised', () => {
    for (const { id } of migrations) expect(id).toMatch(/^\d{4}_[a-z0-9_]+$/);
  });
});

describe('no upgrade, no copy (AC-2)', () => {
  it('makes no copy for a fresh install', () => {
    const instance = open();
    instance.close();

    expect(instance.backup).toBeUndefined();
    expect(listed()).toEqual([]);
  });

  it('makes no copy for a database file without tables', () => {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.writeFileSync(dbPath, '');

    open().close();

    expect(listed()).toEqual([]);
  });

  it('neither copies nor prunes when nothing is pending', () => {
    seed();
    const names = [1, 2, 3, 4, 5, 6, 7].map(n => `before-000${n}_old.sqlite`);
    names.forEach((name, i) => put(name, i + 1));

    const instance = open();
    instance.close();

    expect(instance.backup).toBeUndefined();
    expect(listed()).toEqual(names);
    expect(fs.readFileSync(path.join(backupDir, names[0]), 'utf8')).toBe(names[0]);
  });
});

describe('copy cannot be written (AC-3)', () => {
  beforeEach(() => {
    seed();
    addColumn();
  });

  it('stops with the folder and the reason, and leaves the database unchanged', () => {
    fs.mkdirSync(path.dirname(backupDir), { recursive: true });
    fs.writeFileSync(backupDir, 'a file where the folder belongs');
    const before = dump(dbPath);

    const error = failureOf(open);

    expect(error.message).toContain(backupDir);
    expect(error.message).toMatch(/EEXIST|ENOTDIR/);
    expect(error.message).toContain('The database is unchanged; no migration was applied.');
    expect(dump(dbPath)).toEqual(before);
  });

  it.each(['fsyncSync', 'renameSync'] as const)(
    'leaves no partial file and keeps earlier copies when %s fails',
    operation => {
      const earlier = [1, 2, 3, 4, 5].map(n => `before-000${n}_old.sqlite`);
      earlier.forEach((name, i) => put(name, i + 1));
      const before = dump(dbPath);
      vi.spyOn(fs, operation).mockImplementation(() => {
        throw new Error('ENOSPC: no space left on device');
      });

      const error = failureOf(open);

      expect(error.message).toContain('ENOSPC');
      expect(listed()).toEqual(earlier);
      expect(dump(dbPath)).toEqual(before);
    },
  );
});

describe('a migration fails (AC-4, AC-5)', () => {
  const failTwoStepUpgrade = () => {
    addColumn();
    fake(() => {
      throw new Error('boom');
    }, '9002_test_broken');
  };

  it('applies nothing of the batch, keeps the copy and says what to do', () => {
    seed();
    const before = dump(dbPath);
    failTwoStepUpgrade();

    const { message } = failureOf(open);

    const copy = path.join(backupDir, COPY);
    expect(message).toContain('Database migration 9002_test_broken failed: boom.');
    expect(message).toContain('No migration of this start was applied.');
    expect(message).toContain(copy);
    expect(message).toContain('Start the previous Aegis version again and report this error.');
    expect(message).not.toContain('scrypt');
    expect(dump(dbPath)).toEqual(before);
    expect(dump(copy)).toEqual(before);
  });

  it('reports the migration and the copy when only the commit fails', () => {
    seed();
    const before = dump(dbPath);
    const applied = appliedIds(dbPath);
    fake(
      db =>
        void db.exec(`PRAGMA defer_foreign_keys = ON;
        CREATE TABLE p (id INTEGER PRIMARY KEY);
        CREATE TABLE c (p REFERENCES p(id));
        INSERT INTO c VALUES (1);`),
    );
    try {
      const { message } = failureOf(open);

      const copy = path.join(backupDir, COPY);
      expect(message).toContain(`Database migration ${FAKE_ID} failed: FOREIGN KEY constraint`);
      expect(message).toContain('No migration of this start was applied.');
      expect(message).toContain(copy);
      expect(dump(dbPath)).toEqual(before);
      expect(appliedIds(dbPath)).toEqual(applied);
      expect(dump(copy)).toEqual(before);
    } finally {
      migrations.splice(SHIPPED);
    }
  });

  it('adds one copy in total over six starts and keeps the earlier copies', () => {
    seed();
    const earlier = [1, 2, 3, 4, 5].map(n => `before-000${n}_old.sqlite`);
    earlier.forEach((name, i) => put(name, i + 1));
    failTwoStepUpgrade();

    for (let i = 0; i < 6; i++) expect(() => open()).toThrow('9002_test_broken');

    expect(listed()).toEqual([...earlier, COPY]);
  });

  it('mentions no copy when a fresh database fails to migrate', () => {
    failTwoStepUpgrade();

    const { message } = failureOf(open);

    expect(message).toContain('Database migration 9002_test_broken failed: boom.');
    expect(message).not.toContain('copy');
  });
});

describe('retention (AC-6, AC-7, AC-8)', () => {
  // Name order is the reverse of age order: age decides, not the name.
  const old = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      name: `before-002${9 - i}_old.sqlite`,
      day: i + 1,
    }));

  const upgradeWith = (copies: { name: string; day: number }[]) => {
    seed();
    copies.forEach(c => put(c.name, c.day));
    addColumn();
    const instance = open();
    instance.close();
    return instance;
  };

  it('keeps exactly the five newest when five exist already', () => {
    const copies = old(5);

    upgradeWith(copies);

    expect(listed()).toEqual([...copies.slice(1).map(c => c.name), COPY].sort());
  });

  it('removes none when four exist already', () => {
    const copies = old(4);

    upgradeWith(copies);

    expect(listed()).toEqual([...copies.map(c => c.name), COPY].sort());
  });

  it('neither removes nor counts files that are not Aegis copies', () => {
    const foreign = [
      'before-0001_x (copy).sqlite',
      'before-0001_x.sqlite.bak',
      'keep-before-upgrade.sqlite',
      'notes.txt',
    ];
    const folder = 'before-0002_folder.sqlite';
    fs.mkdirSync(path.join(backupDir, folder), { recursive: true });
    foreign.forEach(name => put(name, 1));
    const copies = old(4);

    upgradeWith(copies);

    expect(listed()).toEqual([...copies.map(c => c.name), ...foreign, folder, COPY].sort());
  });

  it('starts anyway and warns with the file name when an old copy cannot be removed', () => {
    const copies = old(6);
    const stuck = path.join(backupDir, copies[0].name);
    const unlink = fs.unlinkSync;
    vi.spyOn(fs, 'unlinkSync').mockImplementation(file => {
      if (file === stuck) throw new Error('EBUSY: resource busy');
      unlink(file);
    });

    const instance = upgradeWith(copies);

    expect(instance.backup?.warnings).toEqual([expect.stringContaining(stuck)]);
    expect(instance.backup?.warnings[0]).toContain('EBUSY');
    expect(listed()).toEqual([copies[0].name, ...copies.slice(2).map(c => c.name), COPY].sort());
    expect(appliedIds(dbPath)).toContain(FAKE_ID);
  });

  it('returns a warning instead of throwing when the folder cannot be listed', () => {
    const missing = path.join(root, 'missing');

    expect(pruneCopies(missing, path.join(missing, COPY))).toEqual([
      expect.stringContaining(missing),
    ]);
  });
});

describe('database from a newer Aegis (AC-9)', () => {
  beforeEach(() => {
    seed();
    sql(dbPath, db =>
      db
        .prepare('INSERT INTO _dsm_migrations (id, name, applied_at) VALUES (?, ?, 1)')
        .run(FUTURE_ID, FUTURE_ID),
    );
  });

  it('refuses, names the database, both fixes and the newest copy this build can open', () => {
    put(`before-0001_initial_users.sqlite`, 1);
    put(COPY, 2);
    put(`before-${FUTURE_ID}.sqlite`, 3);
    const copiesBefore = listed();
    const before = dump(dbPath);

    const { message } = failureOf(open);

    expect(message).toContain(`The database ${dbPath} was upgraded by a newer Aegis.`);
    expect(message).toContain('Update Aegis, or restore the copy made before the upgrade');
    expect(message).toContain(path.join(backupDir, COPY));
    expect(message).not.toContain('scrypt');
    expect(dump(dbPath)).toEqual(before);
    expect(listed()).toEqual(copiesBefore);
  });

  it('refuses without applying or copying when a migration is also pending', () => {
    addColumn();
    const before = dump(dbPath);

    expect(() => open()).toThrow('upgraded by a newer Aegis');

    expect(dump(dbPath)).toEqual(before);
    expect(listed()).toEqual([]);
  });

  it('names the copy folder and says that no usable copy was found', () => {
    put(`before-${FUTURE_ID}.sqlite`, 1);

    const { message } = failureOf(open);

    expect(message).toContain(`No usable copy was found in ${backupDir}.`);
    expect(message).not.toContain(FUTURE_ID);
  });

  it('refuses also when the caller gives no copy folder', () => {
    expect(() => initDatabase({ dbPath, vaultKeyDir: root })).toThrow(
      'Update Aegis, or restore a copy made before the upgrade.',
    );
  });
});

describe('rollback with the copy (AC-10)', () => {
  it('returns the earlier accounts and decryptable secrets to the previous version', () => {
    seed();
    const secret = encryptVaultSecret('rcon-secret', resolveVaultKey(root));
    sql(dbPath, db => {
      db.exec('CREATE TABLE kept_secret (value TEXT)');
      db.prepare('INSERT INTO kept_secret VALUES (?)').run(secret);
    });
    const before = dump(dbPath);
    fake(db => void db.exec('DELETE FROM users; DELETE FROM kept_secret'));
    open().close();

    migrations.splice(SHIPPED);
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
    fs.copyFileSync(path.join(backupDir, COPY), dbPath);
    open().close();

    expect(dump(dbPath)).toEqual(before);
    const stored = sql(dbPath, db => db.prepare('SELECT value FROM kept_secret').pluck().get());
    expect(decryptVaultSecret(stored as string, resolveVaultKey(root))).toBe('rcon-secret');
  });
});
