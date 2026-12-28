# Persistence

|              |                                                                   |
| :----------- | :---------------------------------------------------------------- |
| **Status**   | Implemented, except where a section says _Planned_ or _Undecided_ |
| **Verified** | Against commit `f8ee56f` (`libs/database`)                        |
| **Audience** | Maintainers and AI agents                                         |

Aegis stores its own state in one SQLite file. Game files stay on disk in their native layout and are never copied into the database. The one exception is the history of `serverDZ.cfg` revisions (see `server_config_revisions`).

## 1. Engine and connection

- `better-sqlite3` with Drizzle ORM. The code lives in `libs/database` (`db.ts`, `schema.ts`, `migrations.ts`, `crypto.ts`).
- The file is `database/manager.sqlite` in the data folder `DSM_DATA_DIR` (default `manager-data` in the working directory, resolved once at start; the log prints the absolute path). The data folder is runtime state: gitignored and never part of an update.
- `initDatabase` creates the folder, opens the file with a 5 s busy timeout and sets these pragmas:

| Pragma         | Value    | Why                                          |
| :------------- | :------- | :------------------------------------------- |
| `journal_mode` | `WAL`    | Readers do not block the writer              |
| `synchronous`  | `NORMAL` | Crash-safe in WAL mode with fewer disk syncs |
| `foreign_keys` | `ON`     | Enforces references and cascades             |
| `busy_timeout` | `5000`   | Absorbs short lock windows                   |

- `initDatabase` opens the file and runs the migrations. It creates no account. A fresh database has an empty `users` table; the first account comes from the first-time setup (section 4).

## 2. Migrations

- Migrations are written by hand in `migrations.ts`, in an ordered array. Each has an id (`0001_initial_users` ... `0030_audit_log`), a name and an `up` function. Drizzle's own migrator and `drizzle-kit` are not used.
- Applied ids are recorded in `_dsm_migrations` (`id`, `name`, `applied_at`).
- `runMigrations` runs all pending migrations inside one `IMMEDIATE` transaction, so two processes that start together do not apply them twice.
- **Copy before an upgrade.** When the database already has applied migrations and the build has more, Aegis first copies it to `backups/database/before-<newest applied id>.sqlite` in the data folder, with `VACUUM INTO` from a second connection while the migration transaction holds the write lock (`db-backup.ts`). The copy includes data still in the write-ahead log. A new copy from the same state replaces the earlier one, so retries of a failing upgrade use one slot. After a successful upgrade the 5 newest copies are kept (by file modification time); files with other names are neither counted nor removed. A copy that cannot be removed is a warning, not an error. A fresh database and a start with no pending migration make no copy.
- **A failed copy or migration stops the start** with exit code 1. No migration of that start is applied. There is no switch that skips the copy.
- **A newer database is refused.** If `_dsm_migrations` holds an id that the build does not know, the start stops before any change and names the newest copy the build can open. Aegis 0.3.0 and older have no such check and open a newer database without a warning.
- **A shipped migration id is never renamed or removed.** Either would make an existing database look newer.
- A migration error message is printed at start, so a migration must not put row content into it.
- The existing migrations are idempotent: they use `CREATE TABLE IF NOT EXISTS` and check `table_info` before `ALTER TABLE`. A new migration follows the same pattern, gets the next number, and updates `schema.ts` in the same change.
- Migrations may move data. `0006` encrypts legacy RCON passwords, `0008` normalizes roles and profile paths, `0009` converts free-text launch parameters into structured options.

## 3. Tables

Application tables.

| Table                      | Purpose                                                                                |
| :------------------------- | :------------------------------------------------------------------------------------- |
| `users`                    | Operator accounts: username, password hash, profile (name, email, time zone, format)   |
| `sessions`                 | One row per sign-in: user agent, IP address, last activity, expiry, refresh token ids  |
| `servers`                  | Managed DayZ servers: paths, ports, RCON, launch options, tracked process state        |
| `steam_settings`           | One row (`id = 'default'`): SteamCMD paths, auth mode, encrypted credentials           |
| `server_mods`              | Mods per server: source, load target, order, Workshop sync state                       |
| `server_mod_keys`          | `.bikey` files Aegis copied into a server's `keys/` folder, per mod (ownership ledger) |
| `server_restart_schedules` | Daily restart times per server: time of day, enabled flag, last handled run            |
| `config_edit_locks`        | Edit lease per server and file kind, with an expiry                                    |
| `server_config_revisions`  | Content and hash of each committed config write, with its source and author            |
| `server_players`           | Seen players per server: BattlEye GUID, Steam64, last name and IP, first and last seen |
| `server_rpt_cursors`       | How far each RPT log of a server has been read                                         |
| `server_module_settings`   | Module On / Off override per server; no row means Auto                                 |
| `audit_log`                | Who did what, to which server and when; failed sign-ins                                |

### Relations

The "an older build ignores ..." notes below apply only to builds without the newer-database check (0.3.0 and older). Newer builds refuse such a database: restore the copy made before the upgrade (see [getting started](../engineering/getting-started.md#upgrade-and-roll-back)).

- `sessions.user_id` references `users` with `ON DELETE CASCADE`.
- `sessions` also holds `refresh_jti` (the current refresh token id), `previous_refresh_jti` and `refresh_rotated_at` (ms, the time of the last rotation). Migration 0013 adds them and deletes sessions without a refresh token id. Rows whose `expires_at` has passed are deleted at start and on each sign-in.
- `server_mod_keys.server_id` references `servers` and `server_mod_keys.mod_id` references `server_mods`, both with `ON DELETE CASCADE`.
- `server_mods.server_id`, `server_restart_schedules.server_id`, `server_players.server_id`, `server_rpt_cursors.server_id`, `server_module_settings.server_id` and both config tables reference `servers` with `ON DELETE CASCADE`.
- `config_edit_locks.user_id` cascades with the user. `server_config_revisions.user_id` is set to `NULL` when the user is deleted, so the history stays.
- `users.must_change_password` (migration `0028`) and `users.disabled` (migration `0029`) default to 0, so existing accounts are unchanged. An older build ignores both: it lets a disabled account sign in and drops the forced change. Delete or reset such accounts before a downgrade.
- `server_module_settings` (migration `0027`) has the primary key `(server_id, module_id)`; `state` is `on` or `off`. An older build ignores the table.
- `audit_log` (migration `0030`) has no foreign keys: names are copied in as text, so a record outlives its account and server. `at` and `first_at` are in ms; `first_at` differs only on a failed sign-in that collects repeated attempts. `details` is JSON. **Retention:** records older than 180 days are deleted, at start and then daily; at most 1,000 failed sign-in records are kept. An older build ignores the table; to remove it, drop it and delete its id from `_dsm_migrations`.
- `config_edit_locks` has the primary key `(server_id, file_kind)`. `server_config_revisions` has an index on `(server_id, file_kind, created_at DESC)`. `server_mods` has unique indexes on `(server_id, workshop_id)` and `(server_id, folder_name)`. `server_restart_schedules` has a unique index on `(server_id, time_of_day)`. `server_mod_keys` has a unique index on `(server_id, mod_id, key_file_name_lower)` and an index on `(server_id, key_file_name_lower)`.

### Notes on columns

- **`users.email`** is unique ignoring ASCII case and surrounding spaces: the unique index `idx_users_email_normalized` is on `lower(trim(email))` for rows where `email IS NOT NULL`, so any number of accounts may have no email. Migration `0014_user_email_unique` and `prepareIdentity` (at every start) create it only when no two accounts share an email; otherwise the start continues, the log names the usernames (never the emails), and the index is created at the first start after the data is fixed. No row is rewritten. Until the index exists, the profile route checks on write. To undo it, run `DROP INDEX IF EXISTS idx_users_email_normalized;`.
- **`users.role`** is `root`, `admin` or `setup`. There is at most one `root`. A `setup` account exists only until the root account is created. An account whose password hash is `!` (`UNUSABLE_PASSWORD_HASH`) cannot sign in, because no password verifies against it.
- **Timestamps** are integers. Most columns are in seconds (`mode: 'timestamp'`). Runtime state and config tables use milliseconds (`mode: 'timestamp_ms'`): `process_started_at`, `last_exit_at`, `pending_stop_at`, `acquired_at`, `expires_at` and the revision `created_at`.
- **`servers`** holds the supervision state that must survive an Aegis restart: the tracked process (`process_pid`, `process_start_token`, `process_started_at`), the last exit (`last_exit_reason`, `last_exit_code`, `last_exit_signal`, `last_exit_at`), a delayed graceful stop (`pending_stop_at`, `pending_stop_requested_at`) a requested restart (`restart_requested`) and, when the pending stop comes from a daily restart time, that time's id (`pending_stop_schedule_id`). `ServerLifecycleService.reconcile()` reads them at boot.
- **`servers.launch_options`** is a JSON column typed as `LaunchOptionsDto` (`libs/api-contracts`). It replaced the free-text `launch_parameters` column.
- **`servers.rcon_password`** is a legacy plaintext column, nullable. Migration `0006` moves its content into `rcon_password_encrypted` and sets it to `NULL`. New writes use only the encrypted column; the plaintext column is still read as a fallback for rows that were not migrated.
- **`server_restart_schedules.time_of_day`** is `HH:MM` in the time zone of the Aegis computer. Migration `0020` adds 00:00, 06:00, 12:00 and 18:00, switched off, to existing servers; new servers get the same. `last_handled_at` (ms) marks the run that is already done with, so a cancelled or skipped run does not come back after an Aegis restart.
- **`steam_settings`** is a singleton: one row with the id `default`, created by migration `0004`. It stores encrypted values for the Steam password, the branch password and the Steam Web API key. `steam_cmd_path`, `steam_workshop_path` and `steam_meta_path` are nullable: `null` means not configured. Migration `0016` rebuilds the table to drop their `NOT NULL` (SQLite cannot drop it in place; every other column is copied unchanged by SQL) and clears the paths `0004` guessed for the platform. On a fresh database it clears every guess; on an existing database it clears a guess only when that path does not exist on disk, and keeps any other value. An older Aegis build cannot read a `null` path (GET fails) until each path is set again, so to roll back restore the database file saved before the upgrade.
- **`server_mod_keys`** (migration `0025`) holds one row per key file a mod put into `keys/`: the file name, its lower-case form, the path inside the mod, the SHA-256 and the copy time. A key file in `keys/` with no row is not owned by Aegis and is never overwritten or deleted. A file is deleted only when no other enabled mod has a row for the same lower-case name. To roll back, restore the database file, or drop the table and delete its id from `_dsm_migrations`; the copied keys stay on disk. See [Steam](steam.md#the-key-ledger).
- **`server_players`** (migration `0022`) is unique on `(server_id, guid)`. `steam64` (migration `0023`) is `NULL` until the player appears in an RPT log; the Bohemia UID is derived on read and not stored. `last_ip` is `''` when the player was only seen in a log. **Retention:** a player not seen for 90 days is deleted, at start and then daily. To roll back both migrations, restore the database file, or drop the table and the column and delete the rows from `_dsm_migrations`. See [player identity](player-identity.md).
- **`server_config_revisions.source`** and **`file_kind`** are enums defined in `libs/api-contracts` (`CONFIG_REVISION_SOURCE_VALUES`, `CONFIG_FILE_KIND_VALUES`).

## 4. Secrets and hashes

- **Passwords** are hashed with scrypt (64-byte key, random 16-byte salt) and stored as `scrypt$N$r$p$salt$hash` (the cost is in the string). Hashes in the older `salt:hex` form still verify and are replaced after the next successful sign-in. Verification uses `timingSafeEqual`. A release before the versioned format cannot verify a rewritten hash, so rolling back after sign-ins needs a password reset.
- **Vault secrets** (Steam credentials and API key, RCON passwords) are encrypted with AES-256-GCM and stored as `iv:authTag:ciphertext`, all in hex, with a random 12-byte IV.
- **The vault key** comes from `STEAM_VAULT_KEY` or `DSM_VAULT_KEY` (a 64-character hex value is used as is, anything else is derived with scrypt). Without either, a random 32-byte key is created once in `manager-data/.vault.key` with mode `0600`. The key is independent of the session secret, which comes from `SESSION_SECRET` or from `manager-data/.session.key` (created once, mode `0600` where the platform supports it).
- Losing the key file makes the stored secrets unreadable. Back it up together with the database.
- **The setup file** `manager-data/setup-credentials.txt` exists only while the first-time setup is open (no `root` account). At start Aegis creates one `setup` account with a random username (`setup-` and 12 hex characters) and a random 32-character password, stores only the scrypt hash, and writes the pair to this file. The file has four lines: a `#` notice, `username: ...`, `password: ...` and `expires: <ISO time>`. It is written through a temporary file with mode `0600` and renamed into place. On Windows, which ignores mode bits, Aegis restricts the temporary file with `icacls` (inheritance removed, full control for the current user and Administrators only) before it writes the pair. If this fails (for example on a non-NTFS volume), the start fails and no file is written. The setup account and its sessions end 60 minutes after creation (second resolution). A start with an unexpired account whose file still verifies keeps both; otherwise the account and the file are replaced. Creating the root account deletes the setup account, a locked seeded `admin` and the file. A start with a `root` account removes any leftover setup account and file.

## 5. Backups

- **Config files** get a backup before each atomic write (see the [overview](overview.md#configuration-files)). Revisions of `serverDZ.cfg` are also kept in `server_config_revisions`.
- **The database** is copied before a start upgrades it (section 2). The copies are in `backups/database/` in the data folder, the last 5 are kept, and no route serves them. They hold password hashes, sessions and encrypted secrets; on Linux a copy has mode `0600`, on Windows it inherits the permissions of the data folder. They do not include the key files (`.vault.key`, `.session.key`).
- **There is no scheduled or manual database backup.** The old design called for the SQLite online backup API and 14 daily snapshots. It is not implemented. To keep your own backup, copy `manager-data/` while Aegis is stopped.

## 6. Planned and undecided

The earlier design described ten tables. The ones below are not implemented, and none is decided:

| Old table           | Would hold                                  | Related open question                                         |
| :------------------ | :------------------------------------------ | :------------------------------------------------------------ |
| `tasks`             | Asynchronous job queue with progress        | Task orchestration ([vision](../product/vision-and-scope.md)) |
| `telemetry_samples` | Downsampled CPU, RAM, FPS and player counts | Telemetry history (`DSM-00181`)                               |
| `scheduled_tasks`   | Cron-style restarts, backups, mod updates   | Automation page                                               |
| `backups`           | Registry of persistence and config backups  | Backup feature in the [backlog](../product/backlog.md)        |
| `mod_keys`          | Links of mod public keys into the server    | Mod key handling                                              |

The old design also named the server table `instances` and allowed three roles (`admin`, `moderator`, `viewer`), which no longer exist. A generic `system_settings` key-value table was part of it too; the code uses `steam_settings` instead.

Each table is added only when its feature starts, with a migration and a section in this document. Two ideas from the old design are still open: writing telemetry in batches (every 20 to 30 seconds) to avoid `SQLITE_BUSY`, and the database backup job from section 5.
