import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

// Only these names are Aegis copies: retention never counts or removes any other file.
const COPY_NAME = /^before-(\d{4}_[a-z0-9_]+)\.sqlite$/;
const TEMP_NAME = /^before-\d{4}_[a-z0-9_]+\.sqlite\.\d+\.tmp(-journal)?$/;
const KEEP = 5;

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // A leftover temporary file never counts as a copy.
  }
}

/** Newest first. */
function listCopies(dir: string): { file: string; stateId: string; mtime: number }[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => {
      const stateId = COPY_NAME.exec(entry.name)?.[1];
      if (!stateId || !entry.isFile()) return [];
      const file = path.join(dir, entry.name);
      return [{ file, stateId, mtime: fs.statSync(file).mtimeMs }];
    })
    .sort((a, b) => b.mtime - a.mtime);
}

/**
 * Copies the committed state of the database, the write-ahead log included. The caller holds the
 * write lock and has written nothing, so no other process can change the database meanwhile.
 */
export function copyDatabase(dbPath: string, dir: string, stateId: string): string {
  const target = path.join(dir, `before-${stateId}.sqlite`);
  const temp = `${target}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const name of fs.readdirSync(dir)) {
      if (TEMP_NAME.test(name)) removeQuietly(path.join(dir, name));
    }
    // VACUUM INTO accepts an empty file, so the copy is never readable beyond its owner.
    fs.closeSync(fs.openSync(temp, 'wx', 0o600));
    // VACUUM cannot run inside the caller's transaction, hence a second connection.
    const reader = new Database(dbPath, { fileMustExist: true, timeout: 5000 });
    try {
      reader.prepare('VACUUM INTO ?').run(temp);
    } finally {
      reader.close();
    }
    // SQLite does not sync the output of VACUUM INTO.
    const handle = fs.openSync(temp, 'r+');
    try {
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    // shortcut: the folder entry is not synced (Windows cannot), so a power cut right here
    // could lose the new copy.
    fs.renameSync(temp, target);
    return target;
  } catch (cause) {
    removeQuietly(temp);
    throw new Error(
      `Could not copy the database before the upgrade to ${dir}: ${reasonOf(cause)}. ` +
        'The database is unchanged; no migration was applied.',
      { cause },
    );
  }
}

/** Keeps `justMade` and the newest others, five in total. Returns warnings and never throws. */
export function pruneCopies(dir: string, justMade: string): string[] {
  let old: { file: string }[];
  try {
    old = listCopies(dir)
      .filter(copy => copy.file !== justMade)
      .slice(KEEP - 1);
  } catch (error) {
    return [`Could not remove old database copies in ${dir}: ${reasonOf(error)}`];
  }

  const warnings: string[] = [];
  for (const { file } of old) {
    try {
      fs.unlinkSync(file);
    } catch (error) {
      warnings.push(`Could not remove the old database copy ${file}: ${reasonOf(error)}`);
    }
  }
  return warnings;
}

/** The newest copy of a state this build knows, judged by its name. */
export function newestUsableCopy(dir: string, knownIds: ReadonlySet<string>): string | undefined {
  try {
    return listCopies(dir).find(copy => knownIds.has(copy.stateId))?.file;
  } catch {
    return undefined;
  }
}
