# Backups

|              |                                                                                                |
| :----------- | :--------------------------------------------------------------------------------------------- |
| **Status**   | Built. Creating checked against a real server on 2026-12-23; deleting is not yet checked there |
| **Audience** | Product owner, maintainers and AI agents                                                       |
| **Related**  | [Backlog](backlog.md) `DSM-00118`, `DSM-00214`, `DSM-00215`, [Vision](vision-and-scope.md)     |

## 1. Goal

An operator takes a backup of a stopped server, sees the backups that exist and deletes the ones no longer needed. This is slice 1. Later slices add restore, download, wipe, a backup before a scheduled restart and pruning.

## 2. What holds player state

`DSM-00214` says to archive `mpmissions/<mission>/storage_*`. On a modded server that is not enough. Observed on a local Chernarus server with Expansion and Terje mods:

| Location                      | Holds                                                 | Size           |
| :---------------------------- | :---------------------------------------------------- | :------------- |
| `<mission>/storage_1/`        | World, bases, vehicles, `players.db`                  | 107 MB         |
| `<mission>/storage_1/backup/` | DayZ's own rotating copies (part of the 107 MB above) | 83 MB          |
| `<mission>/terje_storage/`    | Terje player profiles                                 | under 1 MB     |
| `<mission>/expansion/`        | Personal storage, player market, trader settings      | 1.5 MB         |
| `profiles/ExpansionMod/`      | ATM balances, groups, quest progress, market          | about 16 MB    |
| `profiles/` (logs and dumps)  | Not player state                                      | most of 190 MB |

Restoring `storage_1` alone would roll back bases and items but keep ATM balances and quest progress, which lets players duplicate or lose money and items.

## 3. Acceptance criteria (slice 1)

These follow the decisions in section 4. One rule governs them: **a backup listed as successful is complete and has been read back.** Anything less is a failure that leaves no archive.

**Contents**

1. The backup holds the whole mission folder. This includes persistence (`storage_*`, with DayZ's own `storage_*/backup/`), the Central Economy files (`db/types.xml`, `db/events.xml`, `cfgeconomycore.xml`, `cfgspawnabletypes.xml`, custom CE folders, mapgroup files), `init.c` and mod data folders.
2. It holds `profiles/` without server logs and crash dumps. A missing profiles folder fails the backup.
3. It holds `serverDZ.cfg`, the BattlEye folder, `ban.txt` and `whitelist.txt` where they exist.

**Create**

4. An operator can create a backup of a stopped server from `/settings/backups`.
5. The backup is refused, with a dedicated error code, when Aegis sees the server as starting, running or stopping, or when the server's query port answers (DayZ started outside Aegis). The same applies to other registered servers with the same install folder. The page disables the action with the reason while this server is running; a running server with the same install folder, or an answering query port, is reported by a red toast after the click.
6. While a backup runs, the server cannot start (manually or on a schedule), its configuration cannot be saved, mod and server updates cannot run on it, and a second backup is refused.

**Reliability**

7. No file is skipped silently. A file that cannot be read fails the backup and is named in the error.
8. A file that changes, appears or disappears while the backup runs fails the backup.
9. A link or junction that points inside the install folder is followed. One that points outside fails the backup and is named. Nothing outside the install folder is read.
10. The archive carries a manifest: every file with its size and SHA-256, the server, mission, time and backup format version.
11. Before success is reported, the finished archive is reopened and every entry is decompressed and compared with the manifest.
12. The archive is written to a temporary file, flushed to disk and renamed only after verification. A failure or an Aegis restart leaves no listed partial archive, and leftover temporary files are removed at the next start.
13. A backup that cannot fit (archive format limit of about 4 GB or 65,000 files, or not enough free disk space) is refused before writing.

**Feedback and list**

14. Progress is visible while the backup runs. Success raises a green toast and failure a red toast with the cause. The list updates without a reload.
15. The page lists the backups of the active server, newest first, with date, size and file count. It has loading, empty and error states, and works at phone width.

**Delete**

16. An administrator can delete one backup from its row, or several with the checkboxes in the first column; the header checkbox selects all. Deleting works while the server runs or is backed up.
17. A confirmation that names the backup, or the number of backups, comes first. Success raises a green toast. A backup that cannot be deleted is named in a red toast and the others are still deleted.
18. Only backup archives of that server can be deleted.

Removing a server from Aegis keeps its backups, so a mistake does not destroy them. The confirmation says that they stay, hold the passwords in clear text and can no longer be listed or deleted in Aegis.

**Safety**

19. Archives are stored under the Aegis data folder, `backups/servers/<serverId>/`.
20. Server passwords inside the archived files never appear in logs or API responses.

Out of scope for slice 1: restore, download, wipe, retention, scheduled backups, backups of a running server, choosing a scope.

**Limits.** The archive sits on the same host, often the same disk, as the server. It does not protect against disk failure until download (slice 2) or a copy elsewhere exists. Restore is not proven by this slice; slice 2 must restore a backup and compare it with the manifest.

## 4. Decisions (2026-12-23)

- A backup holds the mission folder, `profiles/` and the server configuration. This widens `DSM-00214`, which named persistence only. Restore (slice 2) must let the operator choose what to put back: player data, settings or both.
- A backup is taken only while the server is stopped. A scheduled restart is the later natural moment (`DSM-00244`).
- Reliability comes before size and speed. `storage_*/backup/` is therefore included: it is the fallback when the live storage was already damaged at backup time.
- Mods, keys and server binaries are not included. Steam can download them again.
