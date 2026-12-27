# Backups: design

|              |                                                     |
| :----------- | :-------------------------------------------------- |
| **Status**   | Approved 2026-12-23. Backup, restore and wipe built |
| **Audience** | Product owner, maintainers and AI agents            |
| **Related**  | [Requirements](../product/backups.md)               |

## 1. Flow

`POST` checks that the server can be backed up, takes the lock and returns a task. The task runs five steps. Any failure deletes the temporary file and ends the task as failed.

1. **Scan.** Walk the sources and record path, size and modification time of every file. Refuse unsafe links, an oversized set and too little free space.
2. **Archive.** Stream the files into `.backup-….zip.<random>.tmp`, hashing each with SHA-256. Add `aegis-manifest.json`. Flush to disk.
3. **Verify.** Reopen the archive, decompress every entry and compare size, SHA-256 and CRC with the manifest and the zip directory.
4. **Re-scan.** Walk the sources again. A file added, removed or changed since step 1 fails the backup.
5. **Publish.** Rename to `backup-YYYYMMDD-HHmmss-SSSZ.zip`.

A file under the final name has therefore passed verification. The list reads the folder, so there is no database table and no migration.

## 2. Sources

| Source        | Path                                       | Rule                                                                                    |
| :------------ | :----------------------------------------- | :-------------------------------------------------------------------------------------- |
| Mission       | The mission named by `serverDZ.cfg`        | Everything. A missing mission fails. The recorded mission too, if it differs and exists |
| Profiles      | The server's profiles folder               | All but `*.rpt`, `*.adm`, `*.log`, `*.mdmp`. A missing folder fails                     |
| Configuration | `serverDZ.cfg`, `ban.txt`, `whitelist.txt` | When present; `serverDZ.cfg` is required                                                |

Sources are resolved with the existing server path rules. Archive names are relative to the install folder. The BattlEye folder is inside the profiles folder, so it is covered. Empty folders are listed in the manifest.

The manifest names the profiles folder (`profiles`) and every mission folder in the archive (`missions`, the one DayZ loads first), so a restore can choose what to put back. A mission recorded under another spelling of the same folder is archived once.

A backup holds no links. A junction or symbolic link (folder or file, also a dangling one) inside a mission or profile folder fails the backup with `SERVER_BACKUP_NESTED_LINK`, naming it; so do restore and wipe, through their safety backup. A mission or profile folder that is itself a link is followed. A link that points outside the install folder fails with `SERVER_BACKUP_UNSAFE_LINK`.

## 3. Who is locked out

"Related servers" are the server and every record with the same install folder, so the same files.

**Before the start**, no related server may be starting, running or stopping (a crashed one counts as stopped), and none may answer an A2S query on its query port. No SteamCMD task may target them.

**While it runs**, these are refused with `SERVER_BACKUP_IN_PROGRESS` for related servers:

- start
- `serverDZ.cfg` save
- ban and whitelist changes
- server update, verify and mod sync
- editing or deleting the server record
- every other write under `/api/v1/servers/:id`, refused by one request hook
- a second backup

The hook lets through calls that change no server file: path validation, the log cleanup preview, `serverDZ.cfg` sync, validate and edit lock, backup deletion, and the module state change (`PUT modules/:moduleId`).

The locks give a clear message early. Step 4 is the safety net for a writer they miss, including DayZ started outside Aegis.

`BackgroundTaskRegistry` holds one SteamCMD slot and, next to it, tasks locked per server: `server_backup`, `server_restore` and `server_wipe`. `lockingKind(serverId)` names the one that holds a server, and `LOCK_ERRORS` its error code (`SERVER_BACKUP_IN_PROGRESS`, `SERVER_RESTORE_IN_PROGRESS`, `SERVER_WIPE_IN_PROGRESS`). `ServerBackupService.blocker(serverId)` answers for the request hook and for `lifecycle.start`: the running lock, or `SERVER_SWAP_INCOMPLETE` for an unfinished file change. None of these tasks blocks SteamCMD work on unrelated servers.

## 4. Contracts

`libs/api-contracts`:

| Item      | Value                                                                                                                                     |
| :-------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| Task kind | `server_backup`; phases `scanning`, `archiving`, `verifying`                                                                              |
| List      | `GET /api/v1/servers/:id/backups` → `{ backups: [...] }`, newest first                                                                    |
| Backup    | `{ id, createdAt, sizeBytes, fileCount, reason }`; `fileCount` is `null` if unreadable; `reason` is `manual`, `pre_restore` or `pre_wipe` |
| Create    | `POST /api/v1/servers/:id/backups` → `202 { task }`, admin only                                                                           |
| Delete    | `POST /api/v1/servers/:id/backups/delete` `{ ids }` → `{ deleted }`, admin only                                                           |

| Error code                                                          | When                                        |
| :------------------------------------------------------------------ | :------------------------------------------ |
| `SERVER_BACKUP_NOT_STOPPED` (409)                                   | A related server runs or answers            |
| `SERVER_BACKUP_IN_PROGRESS` (409)                                   | An action hits the lock                     |
| `TASK_CONCURRENCY_CONFLICT` (409)                                   | A SteamCMD task targets the server          |
| `SERVER_BACKUP_NESTED_LINK` (422)                                   | A link inside a mission or profile folder   |
| `SERVER_BACKUP_UNSAFE_LINK`, `_TOO_LARGE`, `_NO_SPACE`              | Task failed at scan; `_FILE_UNREADABLE` too |
| `SERVER_BACKUP_FILE_UNREADABLE`, `_FILES_CHANGED`, `_VERIFY_FAILED` | Task failed later                           |
| `SERVER_BACKUP_DELETE_FAILED` (500)                                 | An archive cannot be deleted                |

Size limit: the existing zip32 limits, applied to the uncompressed total. Free space needed: that total plus 512 MB.

## 5. Server changes

- `services/archive/zip-writer.ts`: the streaming writer moves out of `server-log-archive-zip.ts` and both features use it. Callers supply each entry as a stream of chunks and hash inside it.
- `services/archive/zip-reader.ts`: the reader and the zip32 limits, moved the same way and used by log restore and backups.
- `services/backups/`: `backup-sources.ts` (scan), `backup-archive.ts` (write and verify), `server-backup.service.ts` (checks, task, list, delete).
- `routes/server-backups.ts`, `dataPaths().serverBackups`.
- Temporary files left by a restart are removed when Aegis starts.
- Cancel uses the existing task cancel endpoint and removes the temporary file.

## 6. Page

`/settings/backups` replaces the placeholder, in `apps/web/src/features/backups/`.

- Header with the active server and a **Back up now** button. When disabled, the reason is visible text, not only a tooltip.
- While a backup runs: phase, progress bar and **Cancel**.
- Table: checkbox, date, size, files, delete. It stays a table on a phone.
- A selection shows the bulk bar with **Delete selected**. Every delete asks for confirmation.
- Loading, empty and error states.
- The running-tasks indicator shows the new kind. The existing task toasts report the result. The list refetches when the task ends.
- Strings in `en-US` and `uk-UA`, and a FAQ entry that says what is included and that backups stay on the same host.

## 7. Restore and wipe

Both take the same checks and lock as a backup, then write a safety backup (`backup-<stamp>-pre-restore.zip`, `-pre-wipe.zip`) before any server file changes.

| Task             | Phases, in order                                               |
| :--------------- | :------------------------------------------------------------- |
| `server_restore` | `unpacking`, `scanning`, `archiving`, `verifying`, `replacing` |
| `server_wipe`    | `scanning`, `archiving`, `verifying`, `deleting`               |

A task cannot be cancelled from `replacing` or `deleting` on (`COMMITTED_TASK_PHASES`). A failed task carries `errorCode` and `errorParams`.

- `backup-restore.ts` reads the manifest and checks version, server, profiles folder, names and roots before anything is written, then unpacks into the swap folder and checks each file.
- `file-swap.ts` is the only code that changes server files. It moves them by rename inside `<install>/.aegis-swap/` (`new/`, `old/`, `journal.json`). An unfinished change is rolled back after a failure, or at the next start of Aegis (`recoverSwaps`). While the folder exists, the server is blocked.
- A restore keeps the current profile logs, and the file modes of what it replaces.

| Route (admin only)                                   | Body                               |
| :--------------------------------------------------- | :--------------------------------- |
| `POST /api/v1/servers/:id/backups/:backupId/restore` | `{ "confirm": "CONFIRM_RESTORE" }` |
| `POST /api/v1/servers/:id/wipe`                      | `{ "confirm": "CONFIRM_WIPE" }`    |

| Error code                                                                       | When                                            |
| :------------------------------------------------------------------------------- | :---------------------------------------------- |
| `SERVER_BACKUP_NOT_FOUND` (404)                                                  | The backup is gone                              |
| `SERVER_BACKUP_DAMAGED`, `_UNSUPPORTED_VERSION`, `_FOREIGN` (422)                | The archive cannot be used                      |
| `SERVER_BACKUP_UNSAFE_PATH`, `_PROFILE_MISMATCH` (422)                           | The manifest names what may not be written      |
| `SERVER_WIPE_NOTHING`, `SERVER_LINKED_FOLDER`, `SERVER_BACKUP_UNSAFE_LINK` (422) | Nothing to wipe, or a link stands in the way    |
| `SERVER_BACKUP_IN_USE` (409)                                                     | Deleting a backup a file change needs           |
| `SERVER_SWAP_FAILED` (task)                                                      | The change failed and was rolled back           |
| `SERVER_SWAP_INCOMPLETE` (409, task)                                             | A change is unfinished; names the safety backup |

## 8. Risks

- Archives hold the server, admin and RCON passwords in clear text, as the game files do. They are created readable by the owner only (mode `0600`; on Windows the data folder's permissions apply).
- Compression runs on the main thread in small chunks. This is enough for hundreds of megabytes. Move it to a worker if requests stall.
- DayZ started outside Aegis and still loading does not answer A2S. Step 4 catches its writes, but not a process that writes nothing during the backup, which leaves the files consistent.

## 9. Tests and order

Each step is one commit with its tests.

1. Contracts and client.
2. Shared zip writer (log archive tests stay unchanged and pass).
3. Scan and verify: unreadable file, inside and outside links, loop, log exclusion, limits, corrupted archive.
4. Registry lock, then the guards in section 3, one test each.
5. Service and routes: change during backup, cancel, restart leftovers.
6. Page, strings, FAQ, feature map.

Manual check before merge: back up the local Chernarus server, extract the archive elsewhere and compare it with the source folders.
