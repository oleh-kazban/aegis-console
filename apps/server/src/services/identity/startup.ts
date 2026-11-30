import { eq } from 'drizzle-orm';

import { ensureUserEmailIndex, users, warmPasswordWork } from '@aegis/database';

import { lockSeededAdmin } from './seeded-admin';
import { deleteExpiredSessions } from './sessions';
import { ensureSetupAccount } from './setup-account';
import { removeSetupFile } from './setup-file';
import type { IdentityDeps, IdentityStartupResult } from './types';

export type { IdentityDeps, IdentityLog, IdentityStartupResult } from './types';

/** The only start-up entry for identity; `main.ts` calls it after `buildApp`, before `listen`. */
export function prepareIdentity(deps: IdentityDeps): IdentityStartupResult {
  const { db, dataDir, log } = deps;
  deleteExpiredSessions(db, (deps.now ?? (() => new Date()))());
  warmPasswordWork();
  for (const usernames of ensureUserEmailIndex(deps.sqlite).conflicts) {
    log.warn(
      `Accounts share an email address, so the unique email index is not created: ${usernames.join(', ')}. Give all but one of them another email; the index is created at the next start.`,
    );
  }
  const lockedSeededAdmin = lockSeededAdmin(deps);

  if (db.select({ id: users.id }).from(users).where(eq(users.role, 'root')).get()) {
    db.delete(users).where(eq(users.role, 'setup')).run();
    try {
      removeSetupFile(dataDir);
    } catch (error) {
      const file = (error as NodeJS.ErrnoException).path ?? dataDir;
      log.warn(`Could not delete the leftover setup credentials file ${file}`);
    }
    return { setup: 'none', lockedSeededAdmin };
  }

  const { state, filePath, expiresAt } = ensureSetupAccount(deps);
  log.warn(
    `First-time setup: sign in with the credentials in ${filePath} (valid until ${expiresAt.toISOString()}). Create the root account on the setup screen.`,
  );
  return { setup: state, filePath, expiresAt, lockedSeededAdmin };
}
