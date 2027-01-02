# Release History & Changelog

This document records all completed product backlog items and operational features delivered in Aegis.

---

## [DSM-00448] Update runtime dependencies and clear the Dependabot alerts

- **Type**: `Chore`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Apply the runtime dependency updates before 1.0. No version named by an open Dependabot alert stays in the production tree.

### Delivered Capabilities

The updates of pull request #228, `minimatch` and `glob` overrides, the Storybook addons.

---

## [DSM-00441] Log cleanup misses error, warning and info logs

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Log rotation and archiving covers every DayZ log type, in both the profiles folder and the server install folder: `.RPT`, `.ADM`, `script`, `crash`, `error`, `warning`, `info`, `server_console.log`, `filesystem.log` and `.mdmp` dumps (`ErrorMessage_*` and `FROZEN_*` are dumps). The same rules apply as today, and the storage totals count them. A file a running server still writes is never touched. One exception to the age rule: `server_console.log` is appended across runs, so it is archived or removed at any age once no server is using its folder. A crashed server counts as stopped. Restore puts each file back into the folder it came from.

### Delivered Capabilities

Retention, inventory totals, archive restore, texts, tests.

---

## [DSM-00440] Steam sign-in returns a raw 500 when SteamCMD cannot be started

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

GitHub issue #230. When the SteamCMD file exists but is not a working program, account sign-in answers `500` with the operating system text. It answers with a named error code, and the web app shows a clear message in every language.

### Delivered Capabilities

The failure to start the SteamCMD process, tests.

---

## [DSM-00439] The missing mod folders message is one unreadable paragraph

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

When enabled mods have no folder, the launch command says how many, links to the Mods page and keeps the names in a list that can be expanded. Today every mod is named in one paragraph.

### Delivered Capabilities

The presentation of this launch problem wherever it is shown.

---

## [DSM-00438] Show a scheduled stop or restart on the dashboard

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

While a stop or restart is scheduled, the dashboard shows its time and a cancel button, as Maintenance does. Today Stop and Restart are greyed out and only a tooltip says why. Stop stays enabled while a restart is pending: it asks for confirmation, then cancels the pending restart and stops the server.

### Delivered Capabilities

The dashboard header controls.

---

## [DSM-00436] Add new server in the server selector does nothing on Server settings

- **Type**: `Bug`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

"Add new server" in the sidebar server selector opens the new server dialog from any page. The click keeps the current page and the selected server.

### Delivered Capabilities

The selector entry.

---

## [DSM-00435] The mod download refusal does not say that another server shares the mods

- **Type**: `Bug`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Downloading or verifying mods is refused while another running server uses the same Workshop mods. The message names that server and says that the mods are shared. Today the web shows the generic "Configuration Locked" text of `SERVER_RUNNING_CONFIG_LOCKED`.

### Delivered Capabilities

The message of this refusal.

---

## [DSM-00434] A mission that fails to compile leaves the server starting with no alert

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

When the mission script does not compile, an alert says that the mission failed to load. It shows in the log health card, the notification bell and the Logs diagnostics. The engine reports `Can't compile mission init script` and `Mission script has no main function, player connect will stay disabled!`. The server status does not change.

### Delivered Capabilities

Detection of both messages and the alert.

---

## [DSM-00433] The serverDZ.cfg editor stays locked after the server stops

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The serverDZ.cfg card follows the live server status. It unlocks when the server stops or fails, and Create from template becomes available for a missing file, without a page reload. It locks when the server starts.

### Delivered Capabilities

The lock state of the serverDZ.cfg card.

---

## [DSM-00432] Show the password strength bar wherever a password is chosen

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The password strength bar appears wherever a password is chosen: first-time setup, the new server dialog (RCON Password) and Server settings (RCON password, only while it is being changed), as well as the temporary password and password change forms. The bar is advisory and never blocks saving. This also delivers `DSM-00424` (the setup screen).

### Delivered Capabilities

The three forms that lacked the bar.

---

## [DSM-00429] Automatic versioning and releases with release-please

- **Type**: `Task`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The version of Aegis comes from the Conventional Commit titles of merged pull requests. Merging the release pull request creates the version tag and the GitHub release.

### Delivered Capabilities

The release-please workflow and configuration, a pull request title check, maintainer documentation.

---

## [DSM-00428] Copy buttons report success over plain HTTP although nothing is copied

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Copying the launch parameters or the compiled command either copies the text or says that it could not. Over plain HTTP on a LAN address `navigator.clipboard` is missing, so the console says that it could not copy.

### Delivered Capabilities

A red toast or a working fallback, tests, a browser check.

---

## [DSM-00426] Server settings page crashes over plain HTTP on a LAN address

- **Type**: `Bug`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The Server settings page (`/settings/server`: ports, paths, config editor, delete) works when the console is opened over plain HTTP on a LAN address. Today the whole page crashes there with `TypeError: crypto.randomUUID is not a function`: browsers provide it only in secure contexts, and `useConfigEditSession.ts` calls it unguarded. Reproduced.

### Delivered Capabilities

A fallback for the session token, tests, a browser check.

---

## [DSM-00425] The "Invalid Config Path" message hides the real cause

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Seen on the Mods page of a server whose install folder does not exist: the toast says that configuration paths failed containment checks or point to a symlink. The server sends the specific reason with `CONFIG_PATH_INVALID`, and the web app drops it. The operator sees what is wrong and can reach Server settings to fix it, in every language.

### Delivered Capabilities

The message for each cause behind `CONFIG_PATH_INVALID`, the link to Server settings, tests, a browser check.

---

## [DSM-00424] Show password strength on the root setup screen

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The setup screen shows the same password strength check as the profile password form. The other screens that set a password (`DSM-00404`, `DSM-00405`, `DSM-00407`) use it too. Delivered together with `DSM-00432`.

### Delivered Capabilities

Sharing the profile strength bar so both features can use it, the setup screen, tests, a browser check.

---

## [DSM-00423] Show the audit log

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00422`

### Summary

`/audit` (root only) lists the recorded actions, newest first and paged, with filters by operator and server and a switch for failed sign-ins.

### Delivered Capabilities

Route, page, tests, a browser check.

---

## [DSM-00422] Record administrative actions

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Aegis stores who did what, to which server and when: every accepted admin change (lifecycle actions, configuration saves, mod changes, backups, restore, wipe, kicks, bans, operator changes and the rest), scheduled restarts, sign-ins, failed sign-ins and own account changes. Records store names as text, so they keep them after the account or server is deleted. No secrets are stored. Records are kept for 180 days.

### Delivered Capabilities

Migration, recording, retention, tests.

---

## [DSM-00421] A server closed outside Aegis does not read as crashed

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

When the server log ends with a clean shutdown, Aegis says the server was stopped outside Aegis. It keeps the failed state.

### Delivered Capabilities

Exit reason, texts, tests.

---

## [DSM-00420] Close the known SteamCMD limits

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The documentation says that a branch password is visible in the process list during an update, and a failed update says that `serverDZ.cfg` was restored (`TD-SRV-034`).

### Delivered Capabilities

Documentation, the failure message, tests.

---

## [DSM-00419] Hide the placeholder pages

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00404, DSM-00423`

### Summary

No menu item or route leads to a placeholder page.

### Delivered Capabilities

Application settings and automation pages, and any other placeholder left.

---

## [DSM-00418] Restart a crashed server, with a crash-loop limit

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The operator switches it on per server. After an unexpected exit Aegis starts the server again. After too many crashes in a short time it stops trying and raises a notification. The limit is set in the requirements.

### Delivered Capabilities

Setting, limit, notification, tests.

---

## [DSM-00417] Start a DayZ server when Aegis starts

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The operator switches it on per server. After a host reboot and the start of Aegis, that server starts. A server that already runs is adopted, not started twice.

### Delivered Capabilities

Setting, start logic, tests.

---

## [DSM-00416] Release version and third-party notices

- **Type**: `Task`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00271`

### Summary

A release has one version, shown in the app and returned by the health route, and ships the license notices of what it bundles.

### Delivered Capabilities

Versioning, notices file, release checks.

---

## [DSM-00411] Back up the database before migrations

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Before a start applies a migration, Aegis saves a copy of the database. A failed migration leaves a usable copy and a clear message. The manual upgrade steps are documented and tested.

### Delivered Capabilities

Snapshot, retention of the copies, upgrade and rollback steps, tests.

---

## [DSM-00410] Content-Security-Policy and HTTPS proxy setup

- **Type**: `Task`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00409`

### Summary

The served web app sends a Content-Security-Policy that it works under. The operator documentation shows a tested HTTPS reverse proxy setup that does not buffer event streams.

### Delivered Capabilities

Security headers, proxy documentation, a browser check.

---

## [DSM-00409] Serve the web app from the server

- **Type**: `Task`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

In production one process serves the built web app and `/api/v1` on one port, same origin. Deep links load the app, and unknown `/api` paths still answer 404.

### Delivered Capabilities

Static serving with caching headers, path safety, tests.

---

## [DSM-00408] Root deletes an admin

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00404`

### Summary

Root deletes an admin after a confirmation. Their sessions end. Root cannot be deleted. The rule that audit records keep the username belongs to `DSM-00422`.

### Delivered Capabilities

Route, confirmation, tests.

---

## [DSM-00407] Root resets an admin's password

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00405`

### Summary

Root sets a new temporary password for an admin. The admin's sessions end, and they change the password at the next sign-in. Root can also revoke an admin's sessions without a reset: all of them, or one from the list of that admin's sessions.

### Delivered Capabilities

Routes, page actions, tests.

---

## [DSM-00406] Root disables and enables an admin

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00404`

### Summary

A disabled admin cannot sign in, and disabling ends their sessions and open event streams at once. Root enables the account again.

### Delivered Capabilities

Migration, routes, sign-in check, page actions, tests.

---

## [DSM-00405] An admin changes the temporary password at first sign-in

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00404`

### Summary

An admin with a temporary password can do nothing else until they set their own. The server enforces it, not only the page.

### Delivered Capabilities

A stored flag (migration), server enforcement, the change screen, tests.

---

## [DSM-00404] Root lists operators and creates an admin

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

On `/settings/operators` root sees all operators and creates an admin with a temporary password. Usernames are unique ignoring case. Only root sees the page and can call its routes.

### Delivered Capabilities

Contracts, client, routes guarded by the root check, page, tests, a browser check.

---

## [DSM-00403] Mods table: the Sync Status column changes width and the content jumps

- **Type**: `Bug`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Known issue. In Mods Management, a row could show two tags in the Sync Status column, so the column grew and the other columns moved. The cell shows one tag with the most urgent state (a task stage, else a disk problem, else the sync status), the rest in a tooltip, and the column keeps its width.

### Delivered Capabilities

Sync Status cell layout, tests, a browser check.

---

## [DSM-00402] Create server: explain a Steam query port collision

- **Type**: `Bug`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The Create server dialog has an optional Steam query port field. Empty keeps the value from `serverDZ.cfg`, or a free port. A value is written to `steamQueryPort` in an existing `serverDZ.cfg`, with a backup. A port that another server uses is shown next to the field, not only in a toast, and says when it comes from `serverDZ.cfg`. Leaving the installation path field fills the empty query port field from that folder's `serverDZ.cfg`. A typed value that would change `serverDZ.cfg` is refused next to the field while another active server record uses the same folder.

### Delivered Capabilities

The field, the write to `serverDZ.cfg`, the inline error, every language, tests.

---

## [DSM-00400] Community edition cleanup

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00399`

### Summary

This repository contains the core and the module mechanism only.

### Delivered Capabilities

Empty build list, removal of the placeholder pages and flags of leaving features, fixture-based mechanism tests, README and documents.

---

## [DSM-00399] Move the world and expansion-ai modules to the private module repository

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00398`

### Summary

Both modules are built from the private module repository.

### Delivered Capabilities

The private repository, its build list and its checks against a named commit of this repository. A module cleanup before build and start, `pnpm start` and `pnpm start:full`, and an edition name in the running app.

---

## [DSM-00398] Move the tactical map and loot heatmap into a world module

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00397`

### Summary

The map is a module with unchanged behaviour.

### Delivered Capabilities

Map and loot pages, map packs, overlay parsers, routes, contracts and strings.

---

## [DSM-00397] Module entry points, shared routes, several pages and dictionaries

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00395`

### Summary

A module can hold a whole feature.

### Delivered Capabilities

Server and web entry points of `@aegis/module-api`, routes that belong to no server, several pages per module, menu sections, module dictionaries and errors, proven with a fixture module.

---

## [DSM-00395] Modules settings page and Expansion menu section

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00394`

### Summary

Operators switch modules on a settings page. Module menu items are in an Expansion section.

### Delivered Capabilities

`/settings/modules`, the `Expansion` menu section, module route, `en-US` / `uk-UA` strings.

---

## [DSM-00394] Detect and switch modules per server

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00393`

### Summary

Aegis detects per server whether a module works there, and the operator can override it.

### Delivered Capabilities

`expansion-ai` manifest, detection, migration, API, server gate, hiding the AI map layers.

---

## [DSM-00393] Module build list and module folders

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A build takes an explicit list of modules.

### Delivered Capabilities

Module folders, build list, generation script, lint rules.

---

## [DSM-00390] Show when Workshop mod versions were fetched and installed, and refresh before sync

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00119, DSM-00375`

### Summary

The `/mods` table showed a stale **Workshop Updated** date, because the date was only refreshed by Check updates. A download marked the mod synced from that stale date, so the status read "Up to date" without asking Steam, and a later check could flip it to "Update available". Every download, batch download, verify, relink and manual mark-synced now fetches the Workshop metadata first, stores the fresh update date, size and the time of the check (`remoteCheckedAt`), and stamps the mod synced from the fresh date. If the fetch fails, or Steam omits the mod or its update time, the download still runs, the mod is not marked synced and the task message carries a warning. The table shows Workshop Updated and **Last installed** (was Last Synced) as relative time with the exact date in a tooltip, and the status tag tooltip shows when Steam was last checked.

### Delivered Capabilities

`remote_checked_at` column and migration, contract field, metadata refresh in the download, verify, relink and mark-synced paths, relative-time cells and tooltips, `en-US` / `uk-UA` strings, unit tests.

---

## [DSM-00389] Restore a historical log archive into the profiles folder

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00385`

### Summary

Expose `POST /api/v1/servers/:id/logs/archives/:fileName/restore` (admin only) and a confirmed **Restore** action in the archives list, so an operator can inspect archived logs in `/logs`, for example during an incident investigation. Extraction is streamed (bounded memory), writes each allow-listed file atomically, never overwrites an existing file, keeps the archive, and holds the per-server cleanup lock. Restored files are a temporary aid: later cleanups may archive or delete them again.

### Delivered Capabilities

Restore endpoint, streamed atomic extraction, confirmation and result toast, `en-US` / `uk-UA` strings, unit tests.

---

## [DSM-00388] Storage summary badge on `/logs` linking to `/maintenance`

- **Type**: `Story`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00383, DSM-00387`

### Summary

Display a compact, non-intrusive storage summary pill in the `/logs` header (e.g. `142 files · 1.8 GB`) backed by `GET /api/v1/servers/:id/logs/storage`, linking directly to the Log Rotation & Archiving card on `/maintenance` so operators reviewing logs have one-click visibility into disk usage and housekeeping.

### Delivered Capabilities

Header storage badge, router link with anchor/section focus, `en-US` / `uk-UA` strings, unit test.

---

## [DSM-00387] Log Rotation & Archiving card on `/maintenance`

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00383, DSM-00384, DSM-00385`

### Summary

Add a **Log Rotation & Archiving** card (`LogRetentionCard`) to `/maintenance` showing the live storage breakdown (RPT, ADM, script, crash logs, crash dumps, and archives), per-server retention controls (hot days, archive toggle/days/size cap, `.mdmp` cap, auto-run on stop), a dry-run preview (_eligible file count & MB_), a manual **"Run cleanup now"** button with result toast and last-run summary, and an expandable historical archives list with Download and confirmed Delete actions.

### Delivered Capabilities

`LogRetentionCard` and subcomponents, React Query hooks, change-aware save & validation, `en-US` / `uk-UA` i18n strings, component tests.

---

## [DSM-00386] Automate log cleanup on server stop and daily background sweep

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00384, DSM-00162`

### Summary

Hook the cleanup runner into the server lifecycle `stopped` transition (including the stop-to-start window during scheduled restarts) when `enabled` and `runOnStop` are active, running with full-stop confidence (zero open file handles on Windows or Linux). Add a lightweight daily background sweep for long-running servers using the live active-file and 10-minute `mtime` safety guard. Persist `lastRunAt` and `lastRunSummaryJson`, and surface failures without blocking server restarts: log a warning, persist them in the last-run summary and show them on the `/maintenance` card (there is no server-side notification system).

### Delivered Capabilities

Post-stop lifecycle hook, daily sweep timer with clean teardown on shutdown, non-blocking error handling, tests.

---

## [DSM-00385] List, download, and delete historical log archives

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00384`

### Summary

Expose `GET /api/v1/servers/:id/logs/archives` (returning filename, date, compressed size, file count, createdAt), `GET /api/v1/servers/:id/logs/archives/:fileName/download` (streaming `application/zip` with `Content-Disposition: attachment`), and `DELETE /api/v1/servers/:id/logs/archives/:fileName`. Enforce strict plain-filename validation (`^logs-\d{4}-\d{2}-\d{2}(?:-\d+)?\.zip$`), symlink rejection, and resolved-path containment on every archive operation.

### Delivered Capabilities

Archive listing, streamed download, single-archive delete, path-traversal & containment tests.

---

## [DSM-00384] Archive old DayZ server logs to daily `.zip` bundles and prune expired files

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00383`

### Summary

Add `fflate` and implement the atomic two-tier cleanup runner with a per-server concurrency lock. Eligible DayZ text logs older than `hotRetentionDays` are bundled by date into `logs-YYYY-MM-DD.zip` inside a dedicated archive directory, written to a `.tmp` file and atomically renamed before unlinking source files; if archiving fails, source files remain untouched. Binary `.mdmp` crash dumps are pruned by count (`maxCrashDumps`), and archives are pruned by age (`archiveRetentionDays`) and oldest-first size cap (`maxArchiveBytes`). Expose `GET`/`PUT /api/v1/servers/:id/logs/retention` and `POST /api/v1/servers/:id/logs/cleanup`.

### Delivered Capabilities

`fflate` integration, atomic zip-then-unlink engine, `.mdmp` count pruning, archive age/size eviction, per-server mutex, policy CRUD + manual cleanup endpoints, failure-safety tests.

---

## [DSM-00383] Discover and inventory DayZ server logs with cross-platform safety guards

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00382`

### Summary

Implement a cross-platform log discovery and dry-run planner for the flat `<server.profilesPath>` root using a strict case-insensitive allowlist (`*.rpt`, `*.adm`, `script_*.log`, `crash_*.log`, and `*.mdmp`), reusing `LOG_KIND_CONFIG` and plain-filename guards from `server-log.ts`. Enforce `realpathSync` root containment, `lstat` symlink/junction rejection, and an active-file guard (always skip the newest file per log family + any file modified within a 10-minute safety window when the server is not confirmed stopped). Expose `GET /api/v1/servers/:id/logs/storage` and `POST /api/v1/servers/:id/logs/cleanup/preview`.

### Delivered Capabilities

Flat-root scanner, dry-run eligibility planner, containment & active-file guards, storage & preview endpoints, cross-platform unit tests (including symlink escape and active-file protection tests).

---

## [DSM-00382] Add log retention policy table and API contracts (migration)

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Add a Drizzle SQLite migration creating `server_log_retention_policies` (keyed by `serverId` with cascade delete) storing per-server retention defaults (`enabled`, `hotRetentionDays`, `archiveEnabled`, `archiveRetentionDays`, `maxArchiveBytes`, `maxCrashDumps`, `runOnStop`, `dailySweepEnabled`, `lastRunAt`, `lastRunSummaryJson`) and define the shared Zod schemas and DTOs in `@aegis/api-contracts` plus typed client methods in `@aegis/api-client`.

### Delivered Capabilities

Drizzle schema + migration, repository helpers, Zod request/response contracts for policy, storage inventory, cleanup preview/result, and archive listing, unit tests.

---

## [DSM-00381] Cross-Platform DayZ Log Rotation, Archiving, and Retention

- **Type**: `Epic`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00382–DSM-00389`

### Summary

Provide deterministic, cross-platform (Windows + Linux) log housekeeping for every registered DayZ server across native DayZ server logs in `<server.profilesPath>` (`.RPT`, `.ADM`, `script_*.log`, `crash_*.log`) and binary crash dumps (`.mdmp`). Enforce a two-tier lifecycle — Hot uncompressed logs for recent days, daily `.zip` archives via pure-JS `fflate`, and age/size-based pruning plus a count-based cap for `.mdmp` dumps — without relying on OS file locks.

### Delivered Capabilities

Per-server retention schema & contracts, flat root `profiles/` scanner & dry-run planner, atomic zip-then-unlink archiver, archive browse/download/delete/restore, post-stop and scheduled automation, `/maintenance` management card, and `/logs` storage summary pill.

---

## [DSM-00380] Server Updates & File Integrity card on `/maintenance` and Verify action in `/mods`

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00377, DSM-00378, DSM-00379, DSM-00346`

### Summary

Add a **Server Updates & Integrity** card on `/maintenance` showing the installed vs. latest Steam `buildid`, _"Check for updates"_, _"Update server"_, and _"Verify server files"_ buttons (disabled with an explanation when the server is running or SteamCMD is unavailable via `DSM-00346`, and warning that `validate` may reset modified vanilla depot files). Add a _"Verify files"_ action to `/mods` row menus and toolbar with live progress feedback.

### Delivered Capabilities

`/maintenance` card, `/mods` verify triggers, live task progress binding, en-US / uk-UA strings, component tests.

---

## [DSM-00379] Verify and repair Workshop mod files, links, and `.bikey` signatures

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00335, DSM-00371, DSM-00337`

### Summary

Provide `POST /api/v1/servers/:id/mods/verify` (scoped to one `modId` or all enabled Workshop mods on a stopped server) that runs SteamCMD `+workshop_download_item 221100 <workshopId> validate` in a single session, then re-verifies and repairs each mod's `@<folderName>` junction/symlink (`DSM-00371`), Linux lowercase filenames, and server `keys/*.bikey` files (`DSM-00337`), returning a per-mod verification summary.

### Delivered Capabilities

Endpoint, SteamCMD `validate` flag support, post-validate link + `.bikey` reconciliation, per-mod report, tests.

---

## [DSM-00378] Update and verify DayZ server files via SteamCMD (`+app_update ... validate`)

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00334, DSM-00345, DSM-00377`

### Summary

Provide `POST /api/v1/servers/:id/update` with `{ mode: 'update' | 'verify' }` that refuses to run while the server is active (`SERVER_RUNNING_CONFIG_LOCKED`), queues a background task (`DSM-00334`), and runs SteamCMD `+force_install_dir <installPath> +app_update <appId> [validate]` while streaming live `task.progress` events. Leaves `profiles/` and `serverDZ.cfg` untouched and reports the updated local `buildid` on completion.

### Delivered Capabilities

Endpoint, SteamCMD `app_update` / `validate` runner, running-server lock guard, error codes, tests with a fake SteamCMD.

---

## [DSM-00377] Check for DayZ Dedicated Server updates against installed Steam build ID

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00345`

### Summary

Provide `GET /api/v1/servers/:id/update-status` (and manual refresh) that reads the locally installed `buildid` and `LastUpdated` timestamp from `<installPath>/steamapps/appmanifest_<appId>.acf` (supporting both Stable `223350` and Experimental `1042420`) and compares it against the latest public Steam branch `buildid`, returning `up_to_date`, `update_available`, or `unknown` with version metadata.

### Delivered Capabilities

`.acf` manifest parser, Steam branch build lookup, API contract & endpoint, unit tests with fixture manifests.

---

## [DSM-00376] DayZ Server Updates and Server/Mod File Integrity Verification

- **Type**: `Epic`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00377–DSM-00380`

### Summary

Enable operators to check whether a newer DayZ Dedicated Server build is available on Steam (Stable `223350` or Experimental `1042420`), apply server patches safely when stopped, and run full file-integrity verification and repair for both the DayZ server installation and its installed Workshop mods (files, `@ModFolder` links, and `.bikey` keys) with live SSE task progress.

### Delivered Capabilities

Steam build ID comparison, SteamCMD `+app_update <appId>` / `validate` runner, Workshop mod `validate` + link/key repair, `/maintenance` and `/mods` UI controls.

---

## [DSM-00375] Batch download missing and outdated Workshop mods in one SteamCMD session

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00335, DSM-00371, DSM-00373`

### Summary

Operators can trigger _"Download missing / Update all"_ from the `/mods` toolbar (or right after importing a preset/collection). Aegis executes all requested `+workshop_download_item 221100 <id>` commands inside a single SteamCMD login session to avoid repeated Steam Guard challenges and rate limits, streaming per-mod progress and linking folders + `.bikey`s as each item completes.

### Delivered Capabilities

Batch endpoint, single-session multi-item SteamCMD runner, `/mods` toolbar action, per-item failure reporting, tests.

---

## [DSM-00374] Add and download a Workshop mod in one step from AddModModal

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00335, DSM-00371, DSM-00336`

### Summary

The Workshop URL and Workshop Search tabs in `AddModModal` include an _"Install via SteamCMD after adding"_ option (defaulting ON when SteamCMD is healthy, and disabled with an explanation when unavailable per `DSM-00346`). Submitting catalogues the mod and immediately queues SteamCMD download, `@<folderName>` linking (`DSM-00371`), and `.bikey` copy (`DSM-00337`) in a single end-to-end flow.

### Delivered Capabilities

Modal toggle, chained add + download dispatch, SteamCMD availability gating, en-US/uk-UA strings, tests.

---

## [DSM-00373] Report on-disk install status for catalogued mods

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00119, DSM-00361`

### Summary

`GET /api/v1/servers/:id/mods` reports each mod's real on-disk installation state (`installed`, `missing`, `broken_link`, `update_available`) by checking `<server.installPath>/@<folderName>` and `meta.cpp` against the server's catalog. `/mods` displays this status badge per row with a direct **Download / Update** action so operators can distinguish DB-only catalog entries from ready-to-boot mods at a glance.

### Delivered Capabilities

Contract field, server disk-state probe, `/mods` status pill & row action, en-US/uk-UA strings, tests.

---

## [DSM-00372] Remove server mod link and guard shared Workshop cache on uninstall

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00371, DSM-00338`

### Summary

When an operator deletes a Workshop mod from a server, Aegis removes only the `@<folderName>` junction/symlink inside `server.installPath` (alongside its `.bikey` via `DSM-00338`) and leaves the shared SteamCMD Workshop cache intact whenever another configured server references the same `workshopId`. Aegis refuses to delete a real (non-link) local mod directory unless explicitly confirmed.

### Delivered Capabilities

Safe unlink logic, multi-server reference check for shared Workshop cache, non-link directory guard, tests.

---

## [DSM-00371] Link downloaded Workshop mod into server install directory (cross-platform)

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00335, DSM-00361`

### Summary

After SteamCMD downloads a Workshop item to `<steamWorkshopPath>/steamapps/workshop/content/221100/<workshopId>`, Aegis mounts it into `<server.installPath>/@<folderName>` using a directory junction on Windows or symlink on Linux so `DayZServer` and `mod-folders.ts` can boot it immediately without manual file copying. On Linux, normalize mod folder contents (`addons/*.pbo`, `meta.cpp`, keys directory) to lowercase as required by the Linux DayZ server binary, and enforce path containment plus `meta.cpp` `publishedid` verification before creating or replacing a link.

### Delivered Capabilities

Cross-platform link/junction creator, Linux lowercase normalizer, path-containment & collision guards, unit tests on fake directories.

---

## [DSM-00368] Players page: one table of online, offline, banned and whitelisted players

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00195`

### Summary

`/players` shows one table of every player the server knows: online, offline, banned and whitelisted. Quick filters (All, Online, Offline, Banned, Whitelisted), one search and a column picker narrow it, the row menu holds the actions of that player, and "Add ban" and "Add to whitelist" sit in the page header. Filter and search are not kept in the URL, and nothing carries over on a server switch.

### Delivered Capabilities

The merged list on `/players`, row action menu (`DSM-00197` to `DSM-00199`, `DSM-00204`), en-US / uk-UA strings, tests.

---

## [DSM-00367] Set the player warning times per server

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00364`

### Summary

On the Maintenance page, in the Stop and restart notifications card, an admin sets the minutes before a stop or restart at which players are warned. Whole numbers from 2 to 60, no duplicates, shown largest first. The default is 30, 20, 15, 10, 5, 4, 3 and 2. The warning at 1 minute is always sent.

### Delivered Capabilities

Storage, contract, the countdown, the Stop and restart notifications card, the warnings line on the Scheduled restarts card, tests.

---

## [DSM-00366] Fix the open Dependabot alerts (minimatch, glob)

- **Type**: `Chore`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

No open Dependabot alert remains for `minimatch` or `glob`. All five are in development dependencies.

### Delivered Capabilities

Storybook patch upgrade, a pnpm override for `minimatch`, the lockfile.

---

## [DSM-00365] Show that a server is still loading until the mission is ready

- **Type**: `Bug`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00191`

### Summary

A server does not show `Running` while it still loads the mission and players cannot join.

### Delivered Capabilities

A loading signal read from the server log after the query answers, the badge and actions for that state, tests.

---

## [DSM-00364] Warn players with a countdown before a stop or restart

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00167, DSM-00168`

### Summary

Players see in-game chat messages before a delayed stop or restart: at the start, at 30, 20, 15, 10, 5, 4, 3 and 2 minutes, and a last one at 1 minute, in the server's player message language.

### Delivered Capabilities

The BattlEye `say -1` command (the old `#say -1` reached nobody), the countdown, stop and restart texts, a per-server language setting (English, Ukrainian), docs, tests.

---

## [DSM-00363] Load the BattlEye RCON config on servers started by Aegis

- **Type**: `Bug`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00125`

### Summary

A server started by Aegis answers RCON with the saved port and password, so that Stop and Restart work.

### Delivered Capabilities

An absolute `-BEpath`, the BattlEye config written from the saved settings before every start with a backup, a refused start when it cannot be written, docs, tests.

---

## [DSM-00361] Launch mods from the folders found on disk

- **Type**: `Bug`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00119`

### Summary

Every enabled mod is loaded from a folder that exists in the install directory, or the start is refused with an error that names the mods.

### Delivered Capabilities

Folder match by `meta.cpp` Workshop id or safe name on start and in the launch preview, the safe name suggested for added and imported mods, a visible DayZ console window on Windows, docs, tests.

---

## [DSM-00360] Keep KPI card sparklines inside the card

- **Type**: `Task`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00185`

### Summary

A KPI card chart has its own place in the card, at a balanced size that is not too small, and never overflows the card, at every dashboard width from a phone to five columns and whatever the length of the number.

### Delivered Capabilities

The `KpiCard` layout in `libs/ui`: chart placement and size at each width.

---

## [DSM-00359] Load levels on the host CPU and memory dashboard cards

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00185`

### Summary

The Host CPU and Host memory cards show under high or critical load a colour and a text label, so the administrator sees it at first sight. The Host memory card shows the used share in percent, with used and total GB on its second line.

### Delivered Capabilities

Normal, High and Critical levels with hysteresis, coloured number and sparkline, host memory in percent, en-US and uk-UA text, docs, tests.

---

## [DSM-00358] Show the Steam Guard code request on every page

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00348`

### Summary

A Steam Guard code request was visible only on the Steam settings page (`TD-WEB-019`). The signed-in shell now listens once on the shared realtime stream and shows a persistent, non-dismissable banner under the header that opens the existing code dialog from any page. The Steam page still opens the dialog by itself.

### Delivered Capabilities

generic `useRealtimeEvent` listener API in `core/realtime`; `SteamGuardProvider` and `SteamGuardNotice`; removal of the Steam page's second `EventSource`; local clearing of a challenge that gets no end event; en-US and uk-UA copy; docs.

---

## [DSM-00357] Measure `.ts` Files in Web App Coverage

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

`apps/web/vitest.config.ts` sets coverage `include: ['src/**/*.tsx']`, which replaces the shared `src/**/*.ts` and leaves every `.ts` file in `apps/web/src` unmeasured (hooks, `*.utils.ts`, `*.queries.ts`, `core/forms`, `core/notifications`, `core/realtime`, …). Their tests run, but coverage never counts them, so the reported web coverage overstates what is measured, and the sdlc checks gate fails any change to a web `.ts` file with "no coverage data". - **Acceptance Criteria**: - **AC-1**: web coverage includes `src/**/*.ts` and `src/**/*.tsx`, keeping the existing excludes (`*.types.ts`, `*.schema.ts`, `main.tsx`, `router.tsx`, `styles/**`, tests, `*.d.ts`, barrels). - **AC-2**: `pnpm test:web:coverage` writes `coverage/apps/web/lcov.info` and it lists the measured `.ts` files. - **AC-3**: overall web coverage stays ≥ 80%, and the sdlc checks gate passes on `master`. - **AC-4**: the "Known gap" note in `.claude/CLAUDE.md` §2 is removed.

### Delivered Capabilities

the web coverage `include` setting, a fresh coverage run, the `.claude/CLAUDE.md` note.

---

## [DSM-00356] Export Mod Preset Action in Mods Management Console

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00354`

### Summary

Add an `Export Preset` action to the `Mods Management` header in `apps/web` allowing operators to download the active server's workshop mods as a community-compatible JSON file (`mods-preset-<server-name>-<YYYY-MM-DD-HH-mm-ss>.json`), strictly omitting local mods, with an option to include or exclude disabled mods.

### Delivered Capabilities

Export button/menu option in `ModsView.tsx`, `ExportPresetModal` preview, preset fetched from `GET /api/v1/servers/:id/mods/export-preset` (`DSM-00354`), file download trigger, notifications, and tests.

---

## [DSM-00355] Import Mods Modal with Dual-Input, Strategy Selector, and Diff Preview

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00353, DSM-00354`

### Summary

Add an `ImportModsModal` in `apps/web` featuring dual input (drag-and-drop `.json` file via `FileUploader` or paste raw JSON), client-side pre-validation, a client-side diff preview with status badges (`New`, `Already Installed`, `Will be removed`) that de-duplicates Workshop IDs like the server, a strategy selector (`Merge with existing` vs. `Replace all`), a confirmation before a replace that removes mods, and form discard protection.

### Delivered Capabilities

`apps/web/src/features/mods/components/ImportModsModal.tsx`, integration in `ModsView.tsx`, TanStack Query invalidation, explicit user feedback toasts (`notifySuccess` / `notifyApiError`), and RTL tests.

---

## [DSM-00354] Mod Preset Contracts, Batched Hydration, and Atomic Server Import API

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00119`

### Summary

Define Zod contracts for the standard community mod preset format (`steamWsMods` and `steamWsServerMods`). Implement `POST /api/v1/servers/:id/mods/import` on Fastify to batch-hydrate metadata via Steam Workshop API (with graceful fallback to preset name on failure) and execute atomic SQLite persistence for both `merge` (append with preserved ordering) and `replace` (Workshop mods follow the preset; mods already installed are updated in place and keep their folder, enabled flag and sync state; local mods keep their load-order slot) modes. The server lock is re-checked inside the transaction after the Steam lookup. Also exposes `GET /api/v1/servers/:id/mods/export-preset`, the single source of truth for preset export.

### Delivered Capabilities

`libs/api-contracts` schemas and DTOs; `libs/api-client` endpoints; Fastify route, controller, and service layer with transaction safety; tests in `apps/server`.

---

## [DSM-00353] FileUploader UI Kit Component with Drop Zone and Drag-and-Drop

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105`

### Summary

Provide an accessible, theme-styled `FileUploader` component in `libs/ui` featuring a visual drop zone, drag-and-drop active state, fallback file-picker click trigger, MIME/extension filtering (`accept`), size bounds (`maxSizeBytes`), and selected file display with removal control.

### Delivered Capabilities

`libs/ui/src/file-uploader/FileUploader.tsx`, styles/variants, clear/remove action, keyboard trigger, invalid file/size error callbacks, Storybook story, and Vitest suite.

---

## [DSM-00352] Keep a stopping server stopping when it is re-adopted after a DSM restart

- **Type**: `Bug`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00168`

### Summary

`reconcile` (`DSM-00162`) re-adopts every live tracked process as `running`, including one that was `stopping` (RCON `#shutdown` already sent, DayZ saving). When that process then exits, the exit is recorded as a crash (`failed` / `crashed`) instead of a graceful stop, and a requested restart (`restart_requested`, `DSM-00168`) is dropped, so the server stays down. The stop watchdog is also not re-armed, so a DayZ that never finishes shutting down is not force-killed. Happens only if DSM restarts during the shutdown window (up to `DSM_SERVER_STOP_TIMEOUT_MS`, 60 s by default).

### Delivered Capabilities

Re-adopt a live `stopping` process as `stopping`; re-arm the stop watchdog for the remaining time (or the full timeout when unknown); its exit is recorded as `stopped` (or `shutdown_timeout` after the watchdog) and a requested restart starts the server; tests in the lifecycle restart / reconcile specs.

---

## [DSM-00351] Import the shared Vitest config with a file extension

- **Type**: `Task`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

All nine project `vitest.config.ts` files import `../../vitest.shared` without an extension. Every Vitest run prints: _"Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is planned to become the default in a future major version of Vite: import \"../../vitest.shared\" without a file extension"_. Once the native loader is the default, the configs stop loading and every test target fails.

### Delivered Capabilities

Import `../../vitest.shared.ts` with its extension in `apps/server`, `apps/web`, `libs/api-client`, `libs/api-contracts`, `libs/database`, `libs/dayz-config`, `libs/platform`, `libs/rcon`, `libs/ui`; the TypeScript setting this needs (`allowImportingTsExtensions` with `noEmit`, or `rewriteRelativeImportExtensions`) in the tsconfig that type-checks the configs; confirm the warning is gone and all test, typecheck and lint targets pass.

---

## [DSM-00350] Show how a stopped server last ended on the Maintenance page

- **Type**: `Story`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00164`

### Summary

The lifecycle status line only shows the last exit reason for a `failed` server (`getServerExitPresentation`, `DSM-00164`). After a force-stop or an RCON stop the server is `stopped` with `lastExit` (`force_stopped`, `stopped`, `exited_while_offline`, `shutdown_timeout`), but the page just says "No server process is running.", so the operator cannot see how or when the last run ended. Show it as secondary information for stopped servers too (e.g. "Force-stopped at …"), keeping the sidebar selector's failed-only emphasis.

### Delivered Capabilities

Maintenance status line for `stopped` + `lastExit`; tests.

---

## [DSM-00349] Confirmation dialogs open with focus on Cancel, not the close button

- **Type**: `Bug`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105`

### Summary

`Confirmation` (and `KeywordConfirmation`) mark the Cancel button `autoFocus`, but the dialog calls `showModal()` in an effect after React has applied `autoFocus`, and the browser's dialog focusing steps then move focus to the first focusable element: the **Close (X)** button. Every confirmation in the app therefore opens with focus on X instead of the safe Cancel action. Not dangerous (never the destructive button), but not the intended default, and keyboard users need an extra Tab to reach Cancel.

### Delivered Capabilities

Initial focus on Cancel after `showModal()` (e.g. native `autofocus` attribute or focusing it after opening) in `libs/ui` `Confirmation` / `KeywordConfirmation`; a test that asserts the focused element after open; check existing consumers (sessions, mods, server config, unsaved changes, force-stop).

---

## [DSM-00348] Keep access tokens out of SSE URLs and request logs

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00173`

### Summary

EventSource cannot send an `Authorization` header, so the web app passes the access token as `?token=` on `GET /api/v1/realtime/sse`. Fastify's request logging records the full URL, so every SSE connection writes the operator's JWT in clear text to DSM's request log (verified in `DSM-00173` QA); URLs can also persist in proxy and browser history. Replace the token in the URL with a short-lived, single-use SSE ticket, and make sure no credential appears in request logs.

### Delivered Capabilities

`POST /api/v1/realtime/ticket` (authenticated) returning a single-use ticket valid for seconds; `/realtime/sse?ticket=` accepting it once; the web realtime connection (`DSM-00173`) and the Steam challenge hook requesting a ticket per (re)connect; request-log serializer redacting `token` / `ticket` query values; removing `?token=` support from `fastify.authenticate`; tests including a log assertion.

---

## [DSM-00347] Startup health notification and dashboard banner

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00344, DSM-00184`

### Summary

A failed startup check adds one notification-centre entry and a dismissible dashboard banner; background reads never toast.

### Delivered Capabilities

Notification, banner, tests.

---

## [DSM-00346] Disable SteamCMD features with an explanation

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00344`

### Summary

Workshop sync and server install / update controls stay focusable but `aria-disabled`, with a "SteamCMD is not configured" tooltip linking to Steam settings.

### Delivered Capabilities

Gating, tests.

---

## [DSM-00345] Preflight SteamCMD check before every SteamCMD operation

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00340`

### Summary

Every SteamCMD operation first verifies the path and fails with `INVALID_STEAMCMD_PATH` when it is missing.

### Delivered Capabilities

Shared preflight, tests.

---

## [DSM-00344] Check SteamCMD at startup and expose dependency health

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00340`

### Summary

At startup and after save / detect / install, DSM checks the SteamCMD path exists and is executable (no `steamcmd +quit`) and exposes the result to the client.

### Delivered Capabilities

Health record, endpoint, tests.

---

## [DSM-00343] Install SteamCMD for me

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00340`

### Summary

With explicit consent, DSM downloads Valve's official SteamCMD archive into `manager-data/steamcmd/`, extracts it atomically, verifies it, and saves the path, with toasts per the feedback contract.

### Delivered Capabilities

Download, atomic extract, verification, tests.

---

## [DSM-00342] Auto-detect SteamCMD installations

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00340`

### Summary

A Detect action calls `POST /api/v1/settings/steam/detect`, which probes `PATH`, `C:\steamcmd`, Steam libraries listed in `libraryfolders.vdf` and `/usr/games/steamcmd`, and returns ranked candidates for the admin to pick.

### Delivered Capabilities

Probe, endpoint, picker, tests.

---

## [DSM-00341] Show 'Not configured' and live path status in Steam settings

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00340`

### Summary

`SteamSettingsView` shows a "Not configured" badge instead of a placeholder path, and next to a configured path shows Found · version, Not found or Not executable (reusing Run Diagnostics data). The "Not configured" badge for all three paths is built with `DSM-00340`; the live path status is still open.

### Delivered Capabilities

Badge, inline status, tests.

---

## [DSM-00340] Allow the SteamCMD path to be 'not configured'

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A migration and `steamSettingsSchema` make `steamCmdPath`, `steamWorkshopPath` and `steamMetaPath` nullable and remove the fabricated first-boot defaults (migration `0004` and the fallback row in `apps/server/src/services/steam/steam-settings.service.ts`); existing configured paths are unchanged. Clear session, Login and diagnostics refuse with `409 INVALID_STEAMCMD_PATH` while the SteamCMD path is unset.

### Delivered Capabilities

Migration, contract change (backward compatible), tests.

---

## [DSM-00339] Running-tasks indicator in the header

- **Type**: `Story`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00334, DSM-00173`

### Summary

The header shows running background tasks with progress.

### Delivered Capabilities

Indicator, tests.

---

## [DSM-00338] Remove a mod's key when it is disabled or removed

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00337`

### Summary

Disabling or removing a mod deletes only the keys DSM added for it, and only when no other enabled mod needs them.

### Delivered Capabilities

Removal with guards, tests.

---

## [DSM-00337] Copy a mod's .bikey into the server keys folder on enable

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00119`

### Summary

Enabling a downloaded mod copies its `.bikey` files into the server's `keys/` folder and records which keys DSM added.

### Delivered Capabilities

Key copy, tracking, tests.

---

## [DSM-00336] Show mod download progress in the mods list

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00335, DSM-00173`

### Summary

Rows in `/mods` show live download progress and the final result.

### Delivered Capabilities

Row progress, toasts, tests.

---

## [DSM-00335] Download one Workshop mod via SteamCMD

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00334, DSM-00345`

### Summary

Operators download or update a catalogued mod; DSM runs `+workshop_download_item` as a background task and reports success or a typed failure.

### Delivered Capabilities

Endpoint, runner, error codes, tests with a fake SteamCMD.

---

## [DSM-00334] Background task registry with progress events

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Long operations run as background tasks with id, kind, server, state (queued, running, succeeded, failed, cancelled) and progress, listed by `GET /api/v1/tasks` and broadcast as `task.progress` SSE events; at most one SteamCMD task runs per host. Tasks live in memory only.

### Delivered Capabilities

Registry, endpoint, event contract, tests.

---

## [DSM-00326] Move form labels and feedback messages into the dictionary

- **Type**: `Task`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00322`

### Summary

Form labels, validation and toast messages go through the i18n layer, with no visible change.

### Delivered Capabilities

Refactor, tests.

---

## [DSM-00325] Choose interface language in Personal Settings

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00323, DSM-00324`

### Summary

A language selector in Personal Settings switches the interface live without reload, saves the choice, and applies it at sign-in.

### Delivered Capabilities

Selector, live switch, persistence, toasts, tests.

---

## [DSM-00324] Persist the operator's interface language

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A migration adds a locale to the operator profile and the profile contract exposes an optional `locale` (backward compatible).

### Delivered Capabilities

Migration, contract, tests.

---

## [DSM-00323] Ukrainian translation for shell, navigation and common actions

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00322`

### Summary

A `uk-UA` dictionary covers every key extracted in the previous slice, with a test that no key is missing.

### Delivered Capabilities

Dictionary, completeness test.

---

## [DSM-00322] Move shell, navigation and breadcrumb strings into the en-US dictionary

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

All hard-coded strings in the shell, navigation, breadcrumbs and common buttons go through the i18n layer, with no visible change.

### Delivered Capabilities

Refactor, existing tests green.

---

## [DSM-00288] Refuse overlapping ports between registered servers

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Saving server settings whose game, query or RCON ports overlap another registered server on the same IP is refused with field errors naming the conflicting server.

### Delivered Capabilities

Validation, field errors, tests.

---

## [DSM-00276] Publish signed appliance archives to GitHub Releases

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00271, DSM-00272`

### Summary

Tagged releases build both appliances in CI and publish archives with SHA-256 checksums and signatures.

### Delivered Capabilities

Release workflow, checksums, signing, tests of the workflow.

---

## [DSM-00275] Reset an operator password from the CLI

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00271`

### Summary

`aegis reset-password <username>` on the host sets a new password and revokes that user's sessions; it requires local shell access and is never exposed over HTTP.

### Delivered Capabilities

CLI command, session revocation, tests.

---

## [DSM-00274] Install and remove DSM as a systemd service

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00272`

### Summary

`aegis service install|uninstall` generates a systemd unit with `KillMode=process` so game servers survive DSM restarts. The service runs as the `sudo` caller or `--user`, never root; install sets folder ownership and permissions; a normal stop ends SteamCMD.

### Delivered Capabilities

Unit generation, CLI commands, live verification.

---

## [DSM-00273] Install and remove DSM as a Windows service

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00271`

### Summary

`aegis service install|uninstall` registers DSM via WinSW to start on boot; stopping the service stops only DSM, and running DayZ servers survive and are re-adopted. The service runs as LocalSystem, and install closes the package and data folders to everyone but Administrators and SYSTEM.

### Delivered Capabilities

WinSW wrapper, CLI commands, live verification that game servers survive.

---

## [DSM-00272] Build a self-contained Linux appliance

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00271`

### Summary

The same appliance layout and launcher for Linux x64.

### Delivered Capabilities

Bundling, launcher, smoke test.

---

## [DSM-00271] Build a self-contained Windows appliance

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A build produces `bin/`, `app/` and `manager-data/` with a bundled Node runtime, the server, the built SPA and native `better-sqlite3` for Windows x64; the `bin` launcher runs DSM in the foreground on a machine without Node installed.

### Delivered Capabilities

Bundling script, launcher, smoke test on a clean environment.

---

## [DSM-00244] Back up persistence before each scheduled restart

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00241, DSM-00214`

### Summary

A schedule option takes a persistence backup after the server stops and before it starts again; a failed backup is reported but does not block the restart. The switch is per daily time and takes a full backup; see backups section 6.

### Delivered Capabilities

Option, pipeline hook, tests.

---

## [DSM-00242] Countdown warnings before scheduled restarts

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00241, DSM-00165`

### Summary

Before a scheduled restart, players get the same `say` countdown as a delayed restart (`DSM-00364`).

### Delivered Capabilities

Warning schedule, tests with a fake clock.

---

## [DSM-00241] Run scheduled restarts

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00240, DSM-00168`

### Summary

At each scheduled time a running server is restarted through the restart pipeline; a stopped server is skipped and logged; runs missed while DSM was down are not replayed.

### Delivered Capabilities

Scheduler loop, skip rules, tests with a fake clock.

---

## [DSM-00240] Create daily restart times and see the next run

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00239`

### Summary

On `/maintenance`, operators add daily restart times for a server, in the Aegis computer's time zone, and see the next scheduled run.

### Delivered Capabilities

Schedules API (create, list), card, toasts, tests.

---

## [DSM-00239] Add restart schedule table (migration)

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A migration adds storage for per-server daily restart times. No behaviour change.

### Delivered Capabilities

Migration and migration test.

---

## [DSM-00221] Wipe server persistence with keyword confirmation

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00214`

### Summary

On `/maintenance`, operators wipe the persistence of a stopped server after typing `CONFIRM_WIPE`; DSM always takes a pre-wipe backup first and aborts the wipe if that backup fails.

### Delivered Capabilities

Wipe endpoint, pre-wipe backup, keyword dialog, toasts, tests.

---

## [DSM-00220] Keep only the last N backups per server

- **Type**: `Story`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00217`

### Summary

Operators set how many backups to keep per server; older ones are pruned after each new backup. Safety backups from restore/wipe are never pruned automatically. Off by default, 1 to 1000 per server. Manual and before-restart backups count; see backups section 6.

### Delivered Capabilities

Setting, pruning, tests.

---

## [DSM-00219] Restore a persistence backup

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00215`

### Summary

Operators restore a backup into a stopped server after keyword confirmation; DSM first takes a safety backup of the current state and swaps atomically, leaving the current state intact if the restore fails.

### Delivered Capabilities

Restore endpoint, safety backup, atomic swap, keyword dialog, tests.

---

## [DSM-00217] Delete a backup with confirmation

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00215`

### Summary

Operators delete one backup, or several selected ones, after confirmation; only files inside the backup directory can be deleted.

### Delivered Capabilities

Endpoint with path guard, confirmation, toasts, tests.

---

## [DSM-00216] Download a backup archive

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00215`

### Summary

Operators download any listed backup archive. Administrators only; the archive holds passwords in clear text, and each download is audited. See backups section 6.

### Delivered Capabilities

Path-safe download endpoint, button, tests.

---

## [DSM-00215] Backups page: list backups and create one

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00214`

### Summary

`/settings/backups` lists a server's backups (date, size, file count) with a "Back up now" action and result toasts; the action is disabled with a reason while the server runs.

### Delivered Capabilities

View, action, states, tests.

---

## [DSM-00214] Create an on-demand backup of server persistence

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00162`

### Summary

`POST /api/v1/servers/:id/backups` archives the mission folder, `profiles/` and configuration of a stopped server (backups) into `manager-data/backups/servers/<serverId>/` with a timestamped name, and `GET` lists them; a running server is refused with a dedicated error code.

### Delivered Capabilities

Archive writer, create and list endpoints, contract, tests.

---

## [DSM-00207] LogViewer component in @aegis/ui

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A reusable log viewer renders a large, growing list of lines virtualised, auto-scrolls to new lines, pauses when the user scrolls up and offers "jump to latest", with accessible live-region semantics.

### Delivered Capabilities

Component, stories, tests with 100k lines.

---

## [DSM-00206] Stream the active RPT log over SSE

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00162`

### Summary

While a server runs, the backend tails its newest `.RPT` file in the profiles directory and broadcasts new lines as `server.log` SSE events, keeping the last N lines in a bounded buffer that `GET /api/v1/servers/:id/logs/rpt` returns for the initial load.

### Delivered Capabilities

File locator, tail from offset, bounded buffer, event and contract, tests with temp files.

---

## [DSM-00204] Manage the server whitelist

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00123, DSM-00368`

### Summary

The players table on `/players` lets operators view, search, add (including optional `// nickname` comments and bulk paste), and remove `whitelist.txt` entries. When `enableWhitelist = 1` is not active in `serverDZ.cfg`, an info notice explains this with a link to `/settings/server`.

### Delivered Capabilities

Whitelist file read/write (atomic, preserving comments), whitelist column, filter and actions on `/players`, config status notice, toasts, tests.

---

## [DSM-00201] Spike: resolve Steam64 and DayZ IDs for connected players

- **Type**: `Spike`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00194`

### Summary

Determine how to map BattlEye GUIDs to Steam64 and DayZ (Bohemia) IDs from available sources (ADM connect lines, GUID derivation from Steam64) and how reliable each is. Output: ADR (player identity).

### Delivered Capabilities

Research, prototype, ADR.

---

## [DSM-00199] List and lift bans

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00198, DSM-00368`

### Summary

The players table on `/players` shows active BattlEye bans (GUID/IP, reason, remaining duration or permanent), lets operators lift a ban after confirmation, and supports adding an offline ban by GUID. Reading/writing `bans.txt` keeps bans usable while the server is stopped, syncing via RCON `loadBans` when running.

### Delivered Capabilities

`bans.txt` / RCON ban list parser, unban and add-ban endpoints, RCON `loadBans` sync, ban column, filter and actions on `/players`, tests.

---

## [DSM-00198] Ban a player with duration and reason

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00195`

### Summary

Operators ban a connected player by GUID with a duration preset (1 h, 1 d, 7 d, permanent) and a reason after confirmation.

### Delivered Capabilities

Endpoint, ban dialog, toasts, tests.

---

## [DSM-00197] Kick a player with a reason

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00195`

### Summary

Operators kick a player from their row with a reason after confirmation; the table refreshes.

### Delivered Capabilities

Endpoint, confirmation dialog, toasts, tests.

---

## [DSM-00196] Broadcast a global in-game message

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00165, DSM-00195`

### Summary

Operators send a message to all players (`say -1`) from `/players`; results toast per the feedback contract.

### Delivered Capabilities

Endpoint, message dialog with length limit, toasts, tests.

---

## [DSM-00195] Players page: read-only table of connected players

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00194`

### Summary

`/players` lists connected players with name, GUID, IP and ping, refreshing periodically, with search by name / GUID and empty / RCON-unavailable states.

### Delivered Capabilities

Table, search, refresh, states, tests.

---

## [DSM-00194] List connected players via RCON

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00165`

### Summary

`GET /api/v1/servers/:id/players` runs RCON `players` and returns each player's slot, name, BattlEye GUID, IP, ping and lobby flag. When the list is unavailable it answers `200` with `available: false` and a reason.

### Delivered Capabilities

Output parser with fixtures, route, contract, tests.

---

## [DSM-00191] Mark a server running only once it answers A2S

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00189, DSM-00162`

### Summary

After start the server stays `starting` until its first A2S answer (instead of a fixed window), however long that takes. There is no readiness deadline and no readiness-timeout exit reason (decided 2026-12-12).

### Delivered Capabilities

Readiness probe, tests.

---

## [DSM-00190] Expose live query info for a running server

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00189, DSM-00162`

### Summary

`GET /api/v1/servers/:id/query` returns A2S info for a running server, cached briefly to avoid flooding, or a typed unavailable state.

### Delivered Capabilities

Route, contract, short cache, tests.

---

## [DSM-00189] Steam A2S_INFO query client

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

A UDP client sends `A2S_INFO` to a server's query port, handles the challenge response, and returns name, map, players, max players, version and round-trip time, or a typed timeout.

### Delivered Capabilities

Protocol codec, challenge handling, timeout, tests with a fake UDP server.

---

## [DSM-00187] Dashboard quick lifecycle actions

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00184, DSM-00169, DSM-00171, DSM-00172, DSM-00170`

### Summary

The dashboard hero hosts the same Start / Stop / Restart / Force-stop controls as the shell with identical rules and feedback.

### Delivered Capabilities

Reuse of the shell controls, tests.

---

## [DSM-00186] Dashboard player count KPI card

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00184, DSM-00190`

### Summary

A KPI card shows current / max players from the A2S query, or "unavailable" when the server does not answer.

### Delivered Capabilities

KPI card, unavailable state, tests.

---

## [DSM-00185] Dashboard CPU and memory KPI cards

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00184, DSM-00178, DSM-00179`

### Summary

KPI cards show the server process and host CPU and memory from the latest telemetry, updating live, with a clear "server not running" state.

### Delivered Capabilities

Four KPI cards, live updates, stopped state, tests.

---

## [DSM-00184] Dashboard hero with server identity, connection info and uptime

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

`/dashboard` replaces the placeholder with a hero for the active server showing name, IP, game and query ports, lifecycle status and uptime since start, plus an empty state when no server exists.

### Delivered Capabilities

Hero banner bound to server detail, status tag, uptime from `runtime.startedAt`, empty state, tests.

---

## [DSM-00179] Push telemetry samples over SSE

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00177`

### Summary

Each sample is broadcast as a `server.telemetry` SSE event; the interval can be set to 2 s, 5 s or 30 s (default 5 s).

### Delivered Capabilities

Event contract, push of every sample, tests.

---

## [DSM-00178] Sample host CPU, memory and disk headroom

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00177`

### Summary

Telemetry also reports host CPU %, total/used memory, and free space on the volume holding the server install.

### Delivered Capabilities

Host sampler, backward-compatible contract extension, tests.

---

## [DSM-00177] Sample the DayZ server process's CPU and memory

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00176, DSM-00162`

### Summary

While a server runs, the backend samples its CPU (core-normalised %) and resident memory at a fixed interval into a bounded in-memory buffer; `GET /api/v1/servers/:id/telemetry` returns the latest samples. Sampling stops with the server.

### Delivered Capabilities

Platform sampler adapter (Windows + Linux), ring buffer, read endpoint and contract, tests with fake samplers.

---

## [DSM-00176] Spike: process and host resource sampling on Windows and Linux

- **Type**: `Spike`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Establish how to sample the DayZ process's CPU, memory, disk I/O, network and handle count, and host CPU/memory/disk, on Windows and Linux without third-party CLI tools, and the cost per sample. Output: ADR with the approach per metric and the infeasible ones.

### Delivered Capabilities

Prototype measurements, ADR.

---

## [DSM-00175] Move the Steam auth challenge onto the shared SSE subscription

- **Type**: `Task`
- **Priority**: `P3 (Low)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00173`

### Summary

`useSteamAuthChallenge` stops opening its own EventSource and consumes `steam.auth.status` from the shared subscription, with no behaviour change.

### Delivered Capabilities

Refactor only; existing tests stay green.

---

## [DSM-00173] Shared web SSE subscription that updates the query cache

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

The web app opens one authenticated EventSource to `/api/v1/realtime/sse` per tab, reconnects with backoff, and routes typed events into the TanStack Query cache, starting with `server.status.changed`. It closes on sign-out.

### Delivered Capabilities

Subscription provider/hook; event-to-cache mapping for server status; reconnect backoff; close on sign-out; tests with a fake EventSource.

---

## [DSM-00172] Restart the active server from the UI

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00171, DSM-00168`

### Summary

A Restart control reuses the stop dialog's delay choice and restarts the server, telling the operator which phase failed if it does.

### Delivered Capabilities

Control, toasts, tests and live QA.

---

## [DSM-00171] Gracefully stop the active server with a delay choice

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00164, DSM-00167`

### Summary

A Stop control opens a dialog to stop now or after a chosen delay with an in-game warning, and lets the operator cancel a pending delayed stop. If RCON is unreachable the error points to force-stop as the remaining option.

### Delivered Capabilities

Stop dialog with delay presets, pending-stop indicator with cancel, toasts, tests.

---

## [DSM-00170] Force-stop the active server with a warning confirmation

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00164`

### Summary

A Force-stop control kills the active server after a confirmation warning that unsaved world progress will be lost; results toast per the feedback contract.

### Delivered Capabilities

Control, confirmation dialog, toasts, tests.

---

## [DSM-00169] Start the active server from the UI

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00164`

### Summary

A Start control starts the active server with a green toast on success and a red toast on any API error. When start is impossible the control stays focusable but disabled and says why (config edit lock held, launch command not ready, transition in progress).

### Delivered Capabilities

Start control, disabled reasons, the user feedback contract, tests and live QA.

---

## [DSM-00168] Restart a server (graceful stop, then start)

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00167`

### Summary

`POST /api/v1/servers/:id/restart` runs the graceful stop (with optional delay) and then a start, reporting a failure in either phase with its own error code. A restart during another transition is refused.

### Delivered Capabilities

Restart route, phase-specific error codes, delay passthrough, tests.

---

## [DSM-00167] Delay a graceful stop with an in-game warning and cancellation

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00163`

### Summary

A stop request may carry `delaySec`: DSM broadcasts an in-game warning (`#say -1`), waits, then runs the graceful stop. The pending stop can be cancelled; the server stays `running` while it waits.

### Delivered Capabilities

`delaySec` on the stop request; warning broadcast; cancel endpoint; one pending stop per server (`409` on a second); fake-clock tests.

---

## [DSM-00166] Keep an RCON session alive and disconnect cleanly

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00161`

### Summary

An open session acknowledges every server message so BattlEye does not resend it, sends a keep-alive before the server's idle timeout, reports when the connection is lost, and closes cleanly on request.

### Delivered Capabilities

Server-message acknowledgement, keep-alive timer, connection-lost event, idempotent close releasing socket and timers.

---

## [DSM-00165] Send an RCON command and receive its full response

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00161`

### Summary

After login, the client sends a command with a sequence number and resolves with the complete response text, reassembling multi-part responses. An unacknowledged command is retried a bounded number of times and then fails with a typed timeout.

### Delivered Capabilities

Sequence numbering (0–255 wrap), acknowledgement matching, multi-part reassembly, bounded retry and timeout; fake-server tests including dropped packets.

---

## [DSM-00164] Show live server status in the shell

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00162, DSM-00173`

### Summary

The shell shows the active server's lifecycle status (`stopped`, `starting`, `running`, `stopping`, `failed`) and, after an unexpected exit, the last-exit reason, updated live from `server.status.changed` without reloading.

### Delivered Capabilities

Status presentation in the shell header / server selector; last-exit reason; cache update via the shared SSE subscription; tests.

---

## [DSM-00163] Gracefully stop a running server via RCON #shutdown

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00162, DSM-00165`

### Summary

`POST /api/v1/servers/:id/stop` sends RCON `#shutdown` so persistence is flushed, waits for exit, and force-kills through `ProcessManager` only when the watchdog timeout expires; the fallback is recorded in the last-exit record. If RCON is unreachable the request fails with a dedicated error code and nothing is killed.

### Delivered Capabilities

Stop route and error codes; watchdog timeout setting; last-exit reason distinguishing graceful exit from fallback kill; tests with a fake RCON server and fake `ProcessManager`.

---

## [DSM-00162] Server Lifecycle State Machine, Start, and Force-Stop

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00124, DSM-00125, DSM-00160`

### Summary

Own the server status machine (`stopped → starting → running → stopping → stopped`, plus `crashed` on unexpected exit) with serialized transitions per server. `POST /api/v1/servers/:id/start` compiles the launch command (`DSM-00125`, refusing when `ready` is false), calls `assertNoActiveEditLock` (`DSM-00124`) and spawns via `ProcessManager`. Persist PID and start time; on DSM startup reconcile stored state with the OS (adopt, or mark crashed/stopped). `POST /api/v1/servers/:id/force-stop` kills the process tree.

### Delivered Capabilities

Status contract change (`crashed`), migration for PID / timestamps, lifecycle service, start and force-stop routes with error codes, startup reconciliation, concurrency guards (double start, start during stop).

---

## [DSM-00161] BattlEye RCON packet codec and login handshake

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104`

### Summary

A BattlEye RCON (BE RCon v2, UDP) client library frames and parses packets with CRC32 and logs in to a server, returning a typed result for success, wrong password, and no answer. The RCON password is never logged.

### Delivered Capabilities

Packet encode/decode with CRC32 validation; login request/response; typed errors (`login_failed`, `timeout`, `unreachable`); tests against an in-process fake BattlEye UDP server.

---

## [DSM-00160] ProcessManager Platform Adapter (Windows Process Tree / Linux Process Groups)

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104`

### Summary

Provide the `ProcessManager` interface and its Windows and Linux implementations (`BACKEND_SPEC.md` §3). Spawn an executable from an argument array with `shell: false` and an explicit working directory, expose the PID, exit code / signal and exit events, capture or discard stdio without blocking, and terminate the whole process tree on demand. Linux: dedicated process group (`detached: true`) and group signalling (`SIGTERM`, then `SIGKILL`). Windows: tree termination that holds even if DSM crashes (Job Object with kill-on-close, or a documented fallback).

### Delivered Capabilities

Interface, two adapters and a platform factory; process-tree force-kill; liveness check by PID; integration tests spawning a real child Node process (with a grandchild) on the CI platform.

---

## [DSM-00138] Unsaved-Changes Navigation Guard for Create/Update Forms

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00137`

### Summary

When an update form has unsaved changes (as defined by `DSM-00137` change tracking), warn the admin before the change is lost: a confirmation dialog on in-app route changes (TanStack Router blocker) and the browser's native prompt on tab close/reload (`beforeunload`).

### Delivered Capabilities

Route-change blocking with a `Confirmation` dialog; `beforeunload` for tab close; reuse of the `DSM-00137` change state.

---

## [DSM-00137] Form UX Conventions: Change-Aware Save, Submit-Time Validation, Inline Errors, and Result Toasts

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105, DSM-00108`

### Summary

Make every create/update form behave consistently: the save/update control is disabled while the form has no changes relative to the last saved values; validation runs when the admin tries to save and then re-validates live; every invalid field (client or server `fieldErrors`) is highlighted with a specific message and the first one receives focus; every server-side create/update/save ends in a green or red toast. The conventions are enforced by QA through the user feedback contract.

### Delivered Capabilities

- Shared change-tracking / submit-validation / focus-first-invalid hook in `apps/web/src/core`.
- Adoption in `ServerSettingsForm`, `SteamSettingsView`, `ProfileIdentityCard`, `PasswordRotationCard`, `EditModModal`, `CreateServerModal`, `AddModModal` (Local Mod); verification of `ServerConfigCard`.
- "No changes to save" tooltip on disabled submit controls; tests per form.

---

## [DSM-00136] Shared CodeMirror 6 `CodeEditor` with Inline Diagnostics and Read-Only Ranges

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105`

### Summary

Deliver a reusable, lazily-loaded `CodeEditor` component in `libs/ui` built on CodeMirror 6, serving as the single text-editing surface for game configuration files across the console (`serverDZ.cfg` in `DSM-00124`, Central Economy XML in `DSM-00120`, future JSON views). The component accepts a pluggable language extension, renders externally supplied diagnostics inline (gutter markers, underlines, hover messages) with `error | warning` severity, supports protected read-only ranges (e.g. DSM-managed secret lines), a global read-only mode, and consumes semantic Aegis CSS variables so all 12 themes render correctly without hardcoded colors.

### Delivered Capabilities

- `CodeEditor` controlled component (`value`, `onChange`, `language`, `diagnostics`, `readOnly`, `readOnlyRanges`, `containerClassName`) with React 19 `ref` prop exposing an imperative handle (focus, scroll-to-line).
- Route-level code splitting so CodeMirror never enters the main bundle.
- Aegis theme extension mapped to CSS variables; line numbers, bracket matching, search, undo history.
- Lightweight `StreamLanguage` mode for Bohemia `.cfg` syntax (comments, strings, numbers, `class` blocks).
- Storybook CSF3 stories and Vitest/RTL tests.

---

## [DSM-00135] DayZ 6-Pair Theme Palette System (Cold, Neutral, Warm) and 3x2 Selector Grid

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00110, DSM-00134`

### Summary

Replace the near-identical cool-blue theme clones with 6 distinct DayZ-inspired light/dark theme pairs organized evenly into 2 Cold (`Namalsk Day`/`Namalsk Night` preserving the `vanilla`/`obsidian` color schemes, `Frostline Day`/`Sakhal Night`), 2 Neutral (`Chernarus Overcast`/`Tisy Bunker`, `Livonia Clearing`/`Nadbor Pine`), and 2 Warm (`Badlands Sun`/`Badlands Dusk`, `Krasno Dawn`/`Signal Flare`) palettes. Preserve pure `#ffffff` card surfaces across light themes while tinting canvas, sidebar, subtle wells, borders, and accents with $\ge 4.5:1$ WCAG AA contrast, and upgrade `ThemeSelectorCard` to a balanced 3x2 (`lg:grid-cols-3`) grid with legacy `localStorage` ID migration.

### Delivered Capabilities

- Complete 12-theme CSS variable definitions in `libs/ui/src/styles/themes.css` and synchronized Storybook toolbar items (`libs/ui/.storybook/preview.tsx`).
- Updated `lightThemeIdSchema` / `darkThemeIdSchema` and legacy ID preprocessing in `apps/web/src/features/theme/theme.types.ts`.
- Updated `LIGHT_THEMES` / `DARK_THEMES` metadata (`useThemePreference.ts`), 3x2 `ThemePaletteGrid` (`ThemeSelectorCard.tsx`), and compact per-theme splash backgrounds in `apps/web/index.html` within the 4KB `GUARD-01` budget.
- Updated unit tests across `ThemeProvider.test.tsx`, `useThemePreference.test.ts`, `ThemeSelectorCard.test.tsx`, and `splash.spec.ts`.

---

## [DSM-00134] Aegis Theme Token Resolution (`@theme inline`), Contrast Hardening, and Transition Freeze

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105, DSM-00106, DSM-00110`

### Summary

Resolve systemic Tailwind v4 `@theme` `:root` scoping leaks, hardcoded `text-white` overrides on dark accents, missing `--color-info*`/`--color-success-fg`/`--color-surface-elevated` tokens, translucent dark toasts, undefined CSS variables (`--color-primary-subtle`, `--color-danger-soft`, `ui-card`), and theme-toggle color smearing identified during live Playwright + semantic redline audits.

### Delivered Capabilities

- `@theme inline` migration in `libs/ui/src/styles/theme.css` and root `data-theme` synchronization in Storybook (`StorybookThemeFrame`).
- Semantic `*-fg` foreground tokens across `Button`, `Tag`, `StatusTag`, `NotificationMenu`, `Pagination`, `TagSelect`, `DatePicker`, and `RootFallback`, plus opaque base backing on `CustomToast`.
- Cleanup of undefined tokens, raw Tailwind palette leaks, and chrome emojis across `apps/web` and `libs/ui`.
- 1-frame `.theme-switching` transition freeze in `ThemeProvider` and replacement of all 17 `transition-all` declarations with explicit compositor/color transitions.

---

## [DSM-00133] SteamCMD Workshop Mod Downloading, Progress Streaming, and `.bikey` Distribution (Phase 2)

- **Type**: `Epic`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00334–DSM-00339, DSM-00371–DSM-00375`

### Summary

Extend `/mods` from catalog & load-order management into automated SteamCMD Workshop binary downloading, async task queue execution with live SSE `task.progress` streaming, and automated `.bikey` public key extraction/symlinking into the active DayZ server `keys/` directory with orphan key cleanup.

### Delivered Capabilities

- Headless SteamCMD `+workshop_download_item` runner and async background task queue integration.
- Real-time SSE progress streaming into `/mods` rows and global task indicator.
- Automated `.bikey` signature distribution and orphan key cleanup on mod disable/uninstall.

---

## [DSM-00132] Animated Unread Notification Bell, Notification Store, and Popup Positioning

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105, DSM-00108, DSM-00121`

### Summary

Replace the static header notification bell with a live `NotificationMenu` backed by a bounded client notification store (`notification.store.ts`) bridged from toast dispatches (`notify.ts`). Add a `prefers-reduced-motion`-safe bell-ring keyframe animation when unread notifications exist, deliver a persisted per-user FAQ greeting notification in `Header`, and eliminate popup coordinate fly-in glitches in `usePopup` via compositor `popup-enter` animation and pre-placement display deferral.

### Delivered Capabilities

- Bounded client notification store (`notification.store.ts`), toast-to-notification bridge (`notify.ts`), and per-user FAQ greeting persistence (`greeting.storage.ts`).
- Animated unread bell keyframes (`keyframes.css`), `NotificationMenu` unread/action wiring, and `Header` integration.
- `usePopup` coordinate reset on close, `offsetWidth` placement lock, and compositor `popup-enter` animation with full Vitest test suites.

---

## [DSM-00131] Multi-Agent SKILL.md Presets, UI/UX Design, and Security Audit Workflows

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104`

### Summary

Migrate workspace agent skills into standardized `.agents/skills/*/SKILL.md` directories, wire `.agents/skills.json` to `sdlc-skills-repo` presets, and introduce DSM-specific `ui-ux-design` and `security-audit` skill specifications synchronized with `.github/copilot-instructions.md`.

### Delivered Capabilities

- Migration of `code-convention`, `code-review`, `feature-implementation`, `react-styleguide`, `tests-implementation`, `typescript-styleguide`, and `webapp-testing` to `SKILL.md` folders.
- New `.agents/skills/ui-ux-design/SKILL.md` (Aegis `h-9` geometry, dual-theme tokens, 9-pass redline protocol) and `.agents/skills/security-audit/SKILL.md`.
- Updated `.agents/skills.json` and `.github/copilot-instructions.md`.

---

## [DSM-00130] Multi-Line Release History Sync and Static Content Parser Hardening

- **Type**: `Bug`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00121`

### Summary

Harden `scripts/sync-static-content.ts` so `history.md` generation reliably preserves multi-line nested Markdown bullet lists, blank lines, CRLF normalization, and single trailing EOF newlines across consecutive runs. Ensure `parseDoneBacklogItems` also handles annotated `DONE` status suffixes and parenthetical scope qualifiers (`Included (...)` / `Excluded / Deferred (...)`) without silently dropping merged PBIs.

### Delivered Capabilities

- Multi-line block extraction (`extractContinuationLines`, `dedentBlockLines`), CRLF/LF normalization, and idempotent `history.md` output in `scripts/sync-static-content.ts`.
- Support for annotated `DONE` statuses and parenthetical `Included (...)` / `Excluded / Deferred (...)` labels in `parseBacklogSection` and `parseScopeField`.
- Comprehensive Vitest unit coverage in `scripts/__tests__/sync-static-content.spec.ts`.

---

## [DSM-00129] Toolchain Modernization, Parallel CI/PR Workflows, and Automated PR Summary

- **Type**: `Task`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104`

### Summary

Upgrade critical runtime, security, Storybook 10.x, ESLint, and Vitest dependencies with exact version pinning, split CI and PR validation pipelines into parallel check jobs with job-scoped Nx caching and path filters, fix cycle-check path alias resolution, and modernize the automated PR architectural summary generator script.

### Delivered Capabilities

- Dependency updates across `package.json` and `pnpm-lock.yaml`, plus shared `.github/actions/setup-workspace/action.yml`.
- Parallelized `.github/workflows/ci.yaml` and `.github/workflows/pr-validation.yaml` pipelines, CodeQL/Sonar/Storybook workflow hardening, and removal of redundant `sonar-fork-pr.yaml`.
- Updated `.github/scripts/generate-pr-summary.cjs` and `.github/scripts/normalize-lcov.cjs`, plus cycle-check path alias fixes (`Header.tsx`).

---

## [DSM-00128] Aegis Console Rebrand, Namespace Migration (`@aegis/*`), and Brand Header Interaction

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00101, DSM-00105`

### Summary

Rebrand the workspace and runtime console from `@dsm/*` to `@aegis/*` / Aegis Console across `apps/web`, `apps/server`, `libs/*`, TypeScript path mappings, Vite/Vitest/Storybook resolvers, and agent documentation. Clean up the footer layout by removing the duplicate animated logo and elevate the brand header lockup into a `/dashboard` navigation link featuring an SVG-isolated 3D hover animation easter egg.

### Delivered Capabilities

- Full package/import migration from `@dsm/*` to `@aegis/*` across `tsconfig.base.json`, `eslint.config.js`, `libs/ui/package.json`, `apps/web`, `apps/server`, and `libs/*`.
- Aegis Console branding across `index.html`, `Sidebar`, and `libs/ui` stories.
- SVG-isolated `.aegis-logo.animate-on-hover:hover` 3D rotation easter egg, clickable `/dashboard` brand header link with mobile drawer close, and duplicate footer logo removal.

---

## [DSM-00126] Steam Integration Workbench, Interactive Authentication, and Credential Vault

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104, DSM-00105, DSM-00107, DSM-00108`

### Summary

Deliver the dedicated Steam integration workbench at `/settings/steam` in `apps/web` alongside backend SteamCMD process orchestration, encrypted credential storage, and reactive Steam Guard handling. Enable operators to configure SteamCMD binary paths (`steamCmdPath`), high-capacity workshop storage directories (`steamWorkshopPath`), metadata caches (`steamMetaPath`), and DayZ Steam application IDs (vanilla server `223350`, experimental server `1042420`, workshop content `221100`). Manage authenticated Steam sessions securely by storing passwords with AES-256-GCM encryption in SQLite (`steam_settings` table) and caching SteamCMD session tickets (`ssfn` / `config.vdf`) to prevent plaintext exposure. Reactively handle Steam Guard 2FA by monitoring child process stdout for both 5-character OTP prompts and Steam Mobile App push confirmations, dispatching info toast notifications and presenting an interactive challenge modal to complete verification.

### Delivered Capabilities

- Dedicated route `/settings/steam` with grouped configuration cards (Account & Authentication, Storage Paths & SteamCMD Runtime, Application IDs & Branch Selection), `Fingerprint` session banner/actions, and dynamic Workshop storage partition capacity `ProgressBar`.
- Dual-Scope Navigation (`server` vs. `appliance`) with a single polymorphic `Sidebar`, contextual top switcher (`<ServerSelector />` vs. `[ ← Server Name ]`), appliance breadcrumbs, and search query parameter isolation.
- Zod API contracts and DTO schemas in `libs/api-contracts` (`SteamSettingsDto`, `UpdateSteamSettingsDto`, `SteamChallengeEventDto`, `SteamChallengeResponseDto`, `SteamChallengeAbortDto`, `SteamDiagnosticsResultDto`, `StorageStats`).
- Encrypted credential vault using AES-256-GCM in SQLite (`steam_settings` singleton table in `libs/database`) with hybrid master key resolution (`STEAM_VAULT_KEY` / `DSM_VAULT_KEY` / `.vault.key`) and atomic TOCTOU-safe key generation (`flag: 'wx'`).
- Defensive timestamp self-healing in migration `0004_steam_settings` and `toSafeIsoDate` route guard.
- Fastify REST controllers in `apps/server` (`GET /api/v1/settings/steam`, `PATCH /api/v1/settings/steam`, `POST /api/v1/settings/steam/session/login`, `POST /api/v1/settings/steam/session/clear`, `POST /api/v1/settings/steam/challenge/respond`, `POST /api/v1/settings/steam/challenge/abort`, `POST /api/v1/settings/steam/diagnostics`).
- Headless SteamCMD runner (`apps/server/src/services/steam/steam-runner.service.ts`) with cached session ticket prioritization, bidirectional `stdin`/`stdout` streams, timeout guards (90s challenge extension), process tree termination, and dual Steam Guard detection (5-character OTP vs Mobile App push).
- Real-time Server-Sent Events (`/api/v1/realtime/sse`) broadcasting Steam challenge and session status events to the reactive Steam Guard modal and diagnostics/toast notifications in `apps/web`.

---

## [DSM-00125] DayZ CLI Launch Parameter Compiler and Process Execution Contract

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104, DSM-00124`

### Summary

Construct a sanitized, OS-agnostic command-line argument compiler that transforms server configuration, port allocations, profile paths, engine flags (`-doLogs`, `-adminLog`, `-freezeCheck`, `-scriptDebug`), and CPU/FPS clamps into a clean argument array (`string[]`) ready for `child_process.spawn()`. Enforce strict input validation preventing shell parameter injection, path traversal, or unescaped characters, and expose an inspection endpoint/helper allowing administrators to preview the exact compiled command line before launching.

### Delivered Capabilities

Strongly typed launch argument compiler; sanitization against argument injection; compilation of standard Bohemia server flags (`-config=`, `-port=`, `-profiles=`, `-cpuCount=`, `-limitFPS=`); CLI preview DTO and REST endpoint.

---

## [DSM-00124] serverDZ.cfg Raw Editor, Validator, Edit Locks, Revisions, and BattlEye Sync

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104, DSM-00123, DSM-00136`

### Summary

Replace per-field gameplay UI controls with a raw text editor for `serverDZ.cfg`: the physical file is the source of truth for every key it contains (including plaintext `password` and `passwordAdmin`), while the database keeps only a read-only parsed projection for `steamQueryPort` and `maxPlayers` (`servers.missionPath` stays DB-owned and is edited via the `Active Mission` `<Select id="missionPath">` dropdown in `StoragePathsCard`, not overwritten from `serverDZ.cfg` `template`). `hostname` lives only in `serverDZ.cfg` and is decoupled from the internal DSM server `name`; the game port remains a DB-owned launch parameter (`-port=`, `DSM-00125`). Under the admin-only operator model (`'admin'` single role in Zod contracts, SQLite migration `0008_admin_only_and_unredacted_revisions`, and `apps/web` UI while preserving fail-closed `ensureAdminRole` / `requireAdmin` + `AUTH_FORBIDDEN_ADMIN_REQUIRED` backend JWT invariants), secrets in `serverDZ.cfg` are edited unmasked without sentinel redaction, `SecurityCredentialsCard` is removed, and decrypted `rconPassword: string | null` (`serverDetailSchema`, `500 VAULT_KEY_UNAVAILABLE` on vault error) is managed via `#server-rcon-password` in `Network & BattlEye RCON`. Editing `serverDZ.cfg` is allowed only while the server is stopped and opens read-only by default (`CodeEditor` `aria-readonly="true"`, `EditorView.editable.of(false)`) until clicking `Edit` acquires a pessimistic per-editor-session DB lease lock with TTL and heartbeat (`Done` restores read-only state); server start is blocked while a lock is held. Every committed write is recorded as a plaintext revision (`server_config_revisions.content`) with author, timestamp, and source. The BattlEye RCON file (`beserver_x64.cfg` / `beserver.cfg` in `<profilePath>/BattlEye/`) remains DSM-generated from `RConPassword`, `RConPort`, and `RConIP`.

### Delivered Capabilities

- **Parser + validator** (pure TypeScript shared lib `libs/dayz-config` / `@aegis/dayz-config`, importable by `apps/web` and `apps/server`): Layer 1 syntax (Bohemia C-style grammar, nested `class Missions { class DayZ { template = "..."; }; };`, diagnostics with line/column); Layer 2 schema (known-key types and ranges; unknown keys → warning); Layer 3 server-side semantics (mission folder exists via `DSM-00123` inspector, `steamQueryPort` conflicts across servers). Diagnostics carry `error | warning` severity; errors block saves. Missing or unparseable `class Missions` template is an error. Client lints live; the server re-validates authoritatively.
- **Byte fidelity**: preserve comments, formatting, CRLF/LF line endings, and UTF-8 BOM; 64 KB size cap.
- **Plaintext config & RCON vault handling**: unmasked `serverDZ.cfg` editing and revisions (`SECRET_PLACEHOLDER`, `libs/dayz-config/src/lib/secrets.ts`, `toSecretReadOnlyRanges`, and encrypted `serverPassword` / `passwordAdmin` DB columns removed); `rconPassword` stored vault-encrypted and returned decrypted in `serverDetailSchema` for `#server-rcon-password` in `Network & BattlEye RCON`; retention cap on `.bak_{timestamp}` files.
- **Edit locks** (`config_edit_locks` table): explicit lock acquisition when clicking `Edit` in the read-only-by-default editor (only when server is stopped), ~2 min TTL renewed by ~30 s heartbeat, release on `Done` or unmount/unload via `fetch(..., { keepalive: true })`, keyed per editor session; conflict response names holder and acquisition time (_"Being edited by X since HH:MM"_); read-only view for non-holders; admin force-takeover recorded as an audit event. Server start rejected while a non-expired lock exists.
- **Running-server guard**: editing rejected with `SERVER_RUNNING_CONFIG_LOCKED` while the server is in any active status; status re-checked at both lock acquisition and save. Editor opens read-only when the server is running.
- **Optimistic hash check** retained as a second line of defence: `PUT` carries the content hash it loaded; mismatch against disk (out-of-band RDP/SSH edits) returns `409`.
- **Revisions** (`server_config_revisions` table): `server_id`, `file_kind`, `content`, `content_hash`, `updated_by`, `updated_at`, `source` (`editor | template | restore | external`); "last updated by/at" derived from the latest row; external disk drift detected on load and recorded with `source = external` (syncing `queryPort` and `maxPlayers` SQLite projection without overwriting `servers.missionPath`); retention ~50 revisions per file; diff view and one-click restore.
- **Template bootstrap & zero-duplication create flow**: generate `serverDZ.cfg` from a baseline template when missing; `CreateServerModal` and `ServerSettingsView` omit `Max Players`, `Steam Query Port`, and duplicated create-time `Profile Path` / `Mission Path` inputs, while `POST /api/v1/servers` auto-resolves omitted fields atomically inside `sqlite.transaction(...).immediate()`.
- **Storage & paths normalization**: migration `0009_normalize_server_profile_path` normalizes `servers.profile_path = 'profiles'` (and `POST /:id/validate-paths` uses `overrides.profilePath ?? 'profiles'`); `StoragePathsCard` uses a 1-per-row vertical stack (`grid-cols-1 gap-4`), removes `DiscoveredMissionsSection`, and exposes an auto-discovered `Active Mission` `<Select id="missionPath">` (with `\`/`/` deduplication via `normalizedMissionPath`) persisted via `PATCH /api/v1/servers/:id` inside `sqlite.transaction(...).immediate()` with `LOCKED_CONFIG_KEYS` protection.
- **API (contract-first)**: `GET /api/v1/servers/:id/config/server-dz` (plaintext content, hash, projection, lock state, last revision); `PUT` (content + loaded hash, requires held lock); `POST .../validate` (dry-run diagnostics); lock acquire / heartbeat / release / takeover endpoints; revisions list / get / restore.
- **UI**: `serverDZ.cfg` editor screen built on `CodeEditor` (`DSM-00136`, read-only by default via `aria-readonly="true"` and `EditorView.editable.of(false)`) with inline diagnostics, lock banner, running-server read-only state, revision history with diff and restore; header `Save changes` button (`type="submit" form="server-settings-form"`) placed next to `Add new server`. Removal of `GameplayRulesCard`, `SecurityCredentialsCard`, `Sidebar`/`ServerSelector`/`ModsView` non-admin role gates, and `router.tsx` non-admin redirects.

---

## [DSM-00123] Server Filesystem Inspector and Mission Discovery Service

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104`

### Summary

Build a dedicated server filesystem inspection and validation engine in `apps/server` (via `libs/platform`). Verify the physical existence and binary execution permissions of the DayZ server executable (`DayZServer_x64.exe` on Windows, `DayZServer` on Linux) under `installPath`. Automatically scan and discover installed missions under `mpmissions/` (e.g. `dayzOffline.chernarusplus`, `dayzOffline.enoch`, `dayzOffline.sakhal`), inspect the profile directory structure (`profiles/`, `profiles/BattlEye`), and verify OS write permissions. Expose validation REST endpoints (`POST /api/v1/servers/:id/validate-paths`) returning structured diagnostic issue reports for missing directories, invalid binaries, or permission errors.

### Delivered Capabilities

Filesystem validator inspecting `installPath`, executable binary presence, profile structure, and mission folders; auto-discovery of valid DayZ missions; REST endpoint and Zod contract for server path validation; diagnostic issue codes (`MISSING_EXECUTABLE`, `MISSING_MISSION`, `PERMISSION_DENIED`).

---

## [DSM-00121] Static Documentation Pipeline, FAQ Modal, and Release History Integration

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104, DSM-00105`

### Summary

Establish an automated static documentation packaging pipeline and deliver an accessible in-app FAQ / Help modal in `apps/web`. Maintain root `faq.md` as the single source of truth for DayZ operator cheatsheets, referenced directly in `README.md` alongside release version history links. Implement `scripts/sync-static-content.ts` to copy `faq.md` and dynamically generate `history.md` from `BACKLOG.md` into `apps/web/public/assets/content/`. Deliver `FaqModal` in `apps/web` rendering formatted markdown via `marked` with instant keyword search filtering, triggered via the header `(?)` button and keyboard shortcut (`Shift + ?`).

### Delivered Capabilities

Root `faq.md` cheatsheet; `README.md` references to FAQ and version history; `scripts/sync-static-content.ts` asset sync and history generator; pre-build integration in `apps/web`; `useStaticDoc` TanStack Query hook; accessible `FaqModal` with `marked` rendering and search filtering; header `(?)` button integration.

---

## [DSM-00119] Steam Workshop Mod Management, Load Order, and Key Distribution (Phase 1)

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105, DSM-00126`

### Summary

Deliver the foundational mod lifecycle workbench at `/mods` alongside Steam Workshop lookup/search APIs and server-scoped mod persistence (`server_mods` SQLite schema & migration `0005`). Provide drag-and-drop and keyboard load order sequencing (`useSortableList`), batch/local/Workshop mod CRUD, encrypted Steam Web API key storage (`steam_settings`), upstream Workshop update detection, sortable columns with column visibility persistence, and a read-only `-mod=` / `-serverMod=` launch parameter preview.

### Delivered Capabilities

- Server-scoped mod inventory (`server_mods` SQLite schema & migration `0005`) and Zod contracts/client endpoints in `libs/api-contracts` and `libs/api-client`.
- Steam Workshop item/collection lookup, keyword search, and encrypted Steam Web API key storage in `steam_settings`.
- Interactive `/mods` workbench with single/batch/local mod CRUD (`AddModModal`, `EditModModal`), upstream update detection & sync acknowledgement, drag-and-drop/keyboard load order sequencing (`useSortableList`), sortable columns, column configurator, and read-only `-mod=` / `-serverMod=` launch flag preview.

---

## [DSM-00110] Dual Visual Theme Palette and Dynamic Style Switching

- **Type**: `Story`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105, DSM-00109`

### Summary

Provide a theme selection engine supporting paired light and dark palettes (e.g. Vanilla and Obsidian) with live theme switching without page reloads. Deliver `ThemeSelectorCard` within the Personal Settings workbench displaying interactive palette swatches, system preference synchronizers, and instant DOM attribute updates. Ensure operator theme preferences are persisted across browser sessions via local storage and synchronized with the backend operator profile record.

### Delivered Capabilities

- Semantic CSS custom property tokens and `data-theme` definitions in `libs/ui/src/styles/{theme.css,themes.css}`.
- React theme state & toggle (`apps/web/src/features/theme/{ThemeProvider.tsx,theme.context.ts,theme.types.ts,ThemeToggleButton.tsx}`).
- Persistence hook (`apps/web/src/features/profile/hooks/useThemePreference.ts`) and `ThemeSelectorCard` (`apps/web/src/features/profile/components/ThemeSelectorCard.tsx`) in `/profile`.

---

## [DSM-00109] Personal Settings Workbench and Stateful Active Sessions

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00107, DSM-00108`

### Summary

Implement the Operator Profile and Personal Settings workbench (`/profile`) allowing logged-in operators to manage their credentials and regional preferences. Provide `ProfileIdentityCard` for editing callsign (display name), notification email, regional timezone, and 12h/24h time formatting. Include `PasswordRotationCard` with strict complexity requirements and a real-time password strength meter, alongside `ActiveSessionsCard` displaying stateful session tokens, parsed user-agent device signatures, client IP addresses, and remote session revocation controls.

### Delivered Capabilities

- SQLite migration `0003_profile_and_sessions` (`users.display_name`, `timezone`, `time_format` + `sessions` table in `libs/database/src/lib/migrations.ts`).
- Zod contracts (`profile.contract.ts`, `session.contract.ts`), client endpoints (`endpoints/{profile.ts,sessions.ts}`), and Fastify routes (`/api/v1/profile`, `/api/v1/auth/profile`, `/api/v1/auth/sessions` in `apps/server/src/routes/{profile.ts,sessions.ts}` + `utils/user-agent.ts`).
- Frontend workbench at `/profile` (`apps/web/src/features/profile/{views/ProfileView.tsx,api/profile.queries.ts,api/profile.mutations.ts}`, `components/{ProfileIdentityCard.tsx,PasswordRotationCard.tsx,PasswordStrengthBar.tsx,ActiveSessionsCard.tsx}`).

---

## [DSM-00108] Unified Toast Notification Dispatcher and Error Translation

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104, DSM-00105`

### Summary

Establish a unified toast notification architecture that transforms low-level REST errors and asynchronous operational mutations into clear, user-facing feedback toasts. Define structured API error contracts (`ApiErrorCode`, `ApiErrorParams`, `ApiFieldErrorsMap`) in `libs/api-contracts` and emit structured error payloads from Fastify route handlers. Mount a global `Toaster` component in `apps/web`, integrate `i18next` localized error dictionaries, and provide high-level notification helpers (`notifySuccess`, `notifyApiError`, `showToast`) that wire directly into TanStack Query mutations and form validation bindings.

### Delivered Capabilities

- Structured error envelope & `ApiErrorCode` registry (`libs/api-contracts/src/lib/error.contract.ts`) plus Fastify helpers (`sendApiError`, `formatZodFieldErrors` in `apps/server/src/utils/api-error.ts`).
- Toast primitives in `libs/ui/src/toast/{Toaster.tsx,CustomToast.tsx,toast.utils.tsx}`.
- Frontend `i18next` error dictionaries (`apps/web/src/core/i18n/{i18n.ts,locales/en-US.ts}`) and notification dispatchers (`notifySuccess`, `notifyApiError`, `showToast` in `apps/web/src/core/notifications/notify.ts`).

---

## [DSM-00107] Operator Authentication and Secure Sign-In Experience

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104, DSM-00105`

### Summary

Deliver an end-to-end authentication and operator login workflow securing the DSM management console. Provide Fastify authentication REST endpoints (`/api/v1/auth/login`, `/api/v1/auth/logout`) with SQLite operator verification and secure `scrypt` password hashing. Build the dedicated `/sign-in` view in `apps/web` featuring the branded `SignInHero`, react-hook-form + Zod validated `SignInForm`, client-side `AuthProvider` session state, and TanStack Router `beforeLoad` redirection guards.

### Delivered Capabilities

- Zod contracts (`libs/api-contracts/src/lib/auth.contract.ts`) and SDK client (`libs/api-client/src/lib/endpoints/auth.ts`).
- Fastify endpoints in `apps/server/src/routes/auth.ts` (`POST /api/v1/auth/login` rate-limited `10 / 1 min`, `/refresh`, `/logout`), `scrypt` helpers + `0001_initial_users` migration (`libs/database`), and JWT + stateful session check (`fastify.authenticate` in `apps/server/src/app/app.ts`).
- Frontend `/sign-in` workbench (`apps/web/src/features/auth/{SignIn.tsx,AuthProvider.tsx,auth.storage.ts,signIn.schema.ts}`, `components/{SignInHero.tsx,SignInForm.tsx}`) and TanStack Router `beforeLoad` guards (`apps/web/src/router.tsx`).

---

## [DSM-00106] Storybook Component Catalog and Interactive Documentation

- **Type**: `Task`
- **Priority**: `P2 (Medium)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00105`

### Summary

Establish an interactive Storybook environment for `libs/ui` that acts as a living style guide and visual documentation catalog for all design system primitives. Build dedicated story files for each UI component covering variant matrices, responsive viewports, state modifiers (hover, focus, disabled, loading), and dynamic theme token rendering. Configure static asset delivery to properly display brand imagery and iconography across stories.

### Delivered Capabilities

- Storybook Vite setup in `libs/ui/.storybook/{main.ts,preview.tsx,StorybookThemeFrame.tsx}`.
- Interactive CSF3 `.stories.tsx` suites colocated across all `libs/ui/src/*` component directories with Controls table bindings.

---

## [DSM-00105] Aegis Design System UI Kit Component Library

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00104`

### Summary

Implement a cohesive, accessible, and lightweight design system component library (`libs/ui`) aligned with the Aegis pastel visual tokens. Provide foundational interactive primitives (`Button`, `Input`, `PasswordInput`, `Checkbox`, `Toggle`, `Select`, `Tag`, `TagInput`, `TagSelect`, `StatusTag`, `Badge`), feedback containers (`Card`, `HeroBanner`, `Notice`, `ProgressBar`, `Skeleton`, `Tooltip`, `EmptyState`, `KpiCard`), data presentation surfaces (`Tabs`, `Pagination`, `Breadcrumbs`, `Table`, `TableBulkActions`, `TableColumnVisibility`), and safety dialogs (`ConfirmationDialog`, `KeywordConfirmationDialog`). Ensure every component satisfies WCAG contrast, ARIA specifications, keyboard focus management, and comprehensive Vitest unit tests.

### Delivered Capabilities

- Reusable component library exported from `libs/ui/src/index.ts` (`autosuggest`, `breadcrumbs`, `button`, `card`, `checkbox`, `confirmation`, `date-picker`, `empty-state`, `hero-banner`, `input`, `kpi-card`, `loader`, `menu`, `notice`, `notification-menu`, `pagination`, `progress-bar`, `select`, `skeleton`, `status-tag`, `table`, `tabs`, `tag`, `tag-input`, `toast`, `toggle`, `tooltip`).
- Shared UI hooks (`libs/ui/src/hooks/{useDebounce.ts,usePopup.ts,useSortableList.ts}`) and design tokens/keyframes (`libs/ui/src/styles/{theme.css,themes.css,keyframes.css,fonts.css}`).
- Vitest + React Testing Library specs alongside every primitive in `libs/ui/src/**`.

---

## [DSM-00104] Full-Stack Monorepo Architecture and Application Bootstrapping

- **Type**: `Task`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

Establish the foundational Nx monorepo architecture, developer tooling, and baseline application runtime shells for the DSM platform. Configure the Fastify backend server (`apps/server`) with environment schema validation, healthcheck probes (`/api/v1/health`), and modular Drizzle ORM database decorators. Configure the React 19 single-page application (`apps/web`) with Vite, TanStack Router topology, TanStack Query client, Tailwind CSS, and strict cross-package compile-time boundary enforcement (`libs/api-contracts`, `libs/api-client`, `libs/database`).

### Delivered Capabilities

- Nx + `pnpm` workspace setup (`nx.json`, `tsconfig.base.json`, `package.json`) with module boundary enforcement and `check:cycles` (Madge).
- Fastify backend bootstrap (`apps/server/src/main.ts`, `app/app.ts`, `config/env.ts`) and health endpoint (`GET /api/v1/health` in `apps/server/src/routes/health.ts`).
- Drizzle ORM + `better-sqlite3` WAL persistence and `runMigrations()` (`libs/database/src/lib/{db.ts,migrations.ts,schema.ts}`).
- Shared Zod contracts (`libs/api-contracts`), type-safe fetch client (`libs/api-client/src/lib/http-client.ts`), and React 19 + TanStack Router/Query shell (`apps/web/src/router.tsx`, `core/query/query-client.ts`).

---

## [DSM-00103] Seamless In-App Bootstrapping and Route Transition Continuity

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00101`

### Summary

When the JavaScript bundle finishes bootstrapping React, TanStack Router, and TanStack Query, the visual experience transitions smoothly from the pre-bootstrap splash into the application shell. The in-app root pending fallback (`RootLoader`) is aligned with the animated Aegis logo identity to prevent layout shift or generic spinner regressions while initial authentication or route data resolves. A subtle reveal/fade transition eliminates abrupt visual jumps as the final UI renders.

### Delivered Capabilities

- `RootLoader` and `RootErrorFallback` in `apps/web/src/components/layout/RootFallback.tsx`.
- `AppErrorBoundary`, `InnerApp`, and `RouterProvider` context wiring (`{ auth, features }`) in `apps/web/src/App.tsx` and `apps/web/src/router.tsx`.

---

## [DSM-00102] Theme-Aware Pre-Bootstrap Loading State and Accessibility

- **Type**: `Story`
- **Priority**: `P1 (High)`
- **Status**: `DONE`
- **Dependencies**: `DSM-00101`

### Summary

When a user with an active dark theme preference or system dark mode launches the application, the pre-bootstrap splash screen displays matching background and logo palette colors instantly to prevent jarring white-screen flashes. The pre-bootstrap loader respects user motion preferences by disabling spinning 3D animations when reduced motion is preferred. Accessible labeling informs screen readers and assistive technology that the application is currently loading.

### Delivered Capabilities

- Synchronous pre-bootstrap script in `apps/web/index.html` reading `localStorage` (`dsm-theme-settings` / `dsm-theme-preference`) and setting `data-theme` on `documentElement` before first paint.
- Light/dark/preferred-scheme CSS custom properties (`--splash-bg`, `--splash-fg-main`, `--splash-fg-secondary`) plus `@media (prefers-reduced-motion: reduce)` animation suppression.
- Screen-reader accessible status semantics (`role="status"`, `aria-live="polite"`, `.sr-only`) on `#dsm-splash`.

---

## [DSM-00101] Instant Pre-Bootstrap Animated Splash Screen

- **Type**: `Story`
- **Priority**: `P0 (Critical)`
- **Status**: `DONE`
- **Dependencies**: `None`

### Summary

When a user opens the application on slow network connections, an animated Aegis logo is displayed immediately in the center of the viewport before JavaScript bundles are downloaded and executed. The pre-bootstrap markup renders with critical self-contained styles to avoid any blank white screen or flash of unstyled content, providing clear visual confirmation that the application is launching. Once React mounts, the initial splash screen seamlessly yields to the mounting application root without visual breakage.

### Delivered Capabilities

- Critical inline SVG and CSS assets in `apps/web/index.html` (`#dsm-splash`, `.aegis-logo.is-loading`, `@keyframes aegis-tent-loading` / `aegis-bridge-loading` with `perspective: 900px`).
- Clean React root mounting handoff in `apps/web/src/main.tsx` (`__dsmRoot` replacing `#dsm-splash` inside `#root`).

---
