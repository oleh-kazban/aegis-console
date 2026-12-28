import fs from 'node:fs';

import { openExistingDatabase } from '@aegis/database';

import { dataPaths } from '../config/data-dir';
import { loadEnv } from '../config/env';
import { nativeModuleLoadMessage } from '../config/native-module';
import { AuditLog } from '../services/audit/audit-log.service';
import { resetPasswordFromHost } from '../services/identity/operators';

const USAGE = `Usage: aegis [command]
  (no command)               Start Aegis.
  reset-password <username>  Set a temporary password for a root or admin account.
  help, --help               Show this text.`;

interface CliIo {
  env?: Record<string, string | undefined>;
  out?: (line: string) => void;
  err?: (line: string) => void;
}

type ExitCode = 0 | 1 | 2;

// Argument values are never echoed: one of them may be a password.
export function runCli(args: string[], io: CliIo = {}): ExitCode {
  const {
    env = process.env,
    out = (line: string) => void process.stdout.write(`${line}\n`),
    err = (line: string) => void process.stderr.write(`${line}\n`),
  } = io;
  const [command, username] = args;

  if (args.length === 1 && (command === 'help' || command === '--help')) {
    out(USAGE);
    return 0;
  }
  if (
    args.length !== 2 ||
    command !== 'reset-password' ||
    username === undefined ||
    username.startsWith('--')
  ) {
    err(USAGE);
    return 2;
  }
  return resetPassword(username, env, out, err);
}

function resetPassword(
  username: string,
  env: Record<string, string | undefined>,
  out: (line: string) => void,
  err: (line: string) => void,
): ExitCode {
  let dataDir = '';
  let database: ReturnType<typeof openExistingDatabase> | undefined;
  try {
    dataDir = loadEnv(env).DSM_DATA_DIR;
    const file = dataPaths(dataDir).database;
    if (!fs.existsSync(file)) {
      err(
        `No Aegis database in ${dataDir}. Set DSM_DATA_DIR to the data folder of the server, or start Aegis once.`,
      );
      return 1;
    }

    database = openExistingDatabase(file);
    if (database.schema !== 'current') {
      err(
        database.schema === 'older'
          ? 'The database is older than this version of Aegis. Start Aegis once, then run this command again. Nothing was changed.'
          : 'The database is from a newer version of Aegis. Run this command from that version. Nothing was changed.',
      );
      return 1;
    }

    const result = resetPasswordFromHost(database, username);
    if (result.kind === 'not-found') {
      err('No root or admin account has that username. Nothing was changed.');
      if (result.setupPending) {
        err('First-time setup is not finished. Start Aegis and follow it.');
      }
      return 1;
    }

    new AuditLog({
      db: database.db,
      sqlite: database.sqlite,
      logger: { error: () => err('Warning: the audit log entry was not written.') },
    }).record({ action: 'operatorResetPassword', actorType: 'system', target: result.username });

    out(`Password reset for ${result.username}.`);
    out(`Temporary password: ${result.temporaryPassword}`);
    out('All sessions of this account are ended. Sign in with this password and choose a new one.');
    if (result.disabled) {
      out('Warning: this account is disabled. It cannot sign in until root enables it.');
    }
    return 0;
  } catch (error) {
    err(failureMessage(error, dataDir));
    return 1;
  } finally {
    try {
      database?.close();
    } catch {
      // The outcome is already decided and reported.
    }
  }
}

function failureMessage(error: unknown, dataDir: string): string {
  // A wrapped query error lists the query parameters, password hash included: report the cause.
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  if (!(cause instanceof Error)) return `The password was not reset: ${String(cause)}`;
  // Without a data folder, `loadEnv` failed and its message already says what to fix.
  if (!dataDir) return cause.message;

  const code = (cause as NodeJS.ErrnoException).code ?? '';
  if (/^SQLITE_(BUSY|LOCKED)/.test(code)) {
    return 'The database is in use by another process. Try again. Nothing was changed.';
  }
  if (/^SQLITE_(READONLY|CANTOPEN|PERM)/.test(code)) {
    return `The database cannot be written. Run this command as the account that owns ${dataDir}. Nothing was changed.`;
  }
  if (/^SQLITE_(CORRUPT|NOTADB)/.test(code)) {
    return `The database is damaged. Restore a copy from ${dataPaths(dataDir).databaseBackups}. Nothing was changed.`;
  }
  return nativeModuleLoadMessage(cause) ?? `The password was not reset: ${cause.message}`;
}
