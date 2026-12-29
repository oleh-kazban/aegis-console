# Appliance, Updater and Backups

|              |                                                                                                                                                                                                                            |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**   | _Partly implemented_: static serving (`DSM-00409`) and the package (`DSM-00271`, `DSM-00272`)                                                                                                                              |
| **Verified** | Against commit `64be3bd3` plus the packaging change: no updater code; the only database copy is the one before an upgrade. The Windows service (`DSM-00273`) is built and checked live on one Windows 11 host (2026-12-29) |
| **Source**   | The backlog epics below and the earlier design (RFC-002), compared with the code and the decisions                                                                                                                         |
| **Audience** | Maintainers and AI agents                                                                                                                                                                                                  |

This is the plan for how Aegis is shipped, installed, updated and backed up on someone's server. Unless a section says it is built, a statement describes the target, not the current state. Where the earlier design, the backlog and the decisions disagree, the section says so.

## 1. Backlog map

| Epic                                                     | Items                                 | State   |
| :------------------------------------------------------- | :------------------------------------ | :------ |
| `DSM-00144` Appliance packaging, services, CLI (P0)      | `DSM-00271` to `DSM-00276`            | Partial |
| `DSM-00145` Self-updater with reconnection               | `DSM-00277` to `DSM-00284`            | Backlog |
| `DSM-00118` Backups, snapshots, controlled wipe          | `DSM-00214` to `DSM-00220` (and more) | Backlog |
| `DSM-00146` Clean-install wizard                         | `DSM-00285` to `DSM-00287`            | Backlog |
| `DSM-00147` Ports: allocation, probe, reachability       | `DSM-00288` and following             | Backlog |
| `DSM-00159` SteamCMD health, auto-detect, guided install | `DSM-00340` to `DSM-00347`            | Backlog |

## 2. Decisions that apply

- **Production serving.** One Fastify process serves the built web app and `/api/v1` on one port, same origin. An optional reverse proxy adds HTTPS and must not buffer SSE ([overview](overview.md#decided)). The static-file serving is done in `DSM-00409`.
- **Node.js.** The latest LTS, pinned, and bundled with the appliance.
- **First run.** An empty database opens a setup screen that creates the `root` account. A host command, `aegis reset-password <username>`, resets a lost root password (`DSM-00275`). It runs from a local shell only: no HTTP route triggers it and it opens no port.
- **Game servers outlive Aegis.** Stopping or updating Aegis never stops DayZ. Aegis finds the running server again at boot (`reconcile`, see the [backend](backend.md#1-startup-and-shutdown)).

## 3. Undecided

- **Release archives.** The package is a folder ([section 4](#4-appliance-layout)). How it is archived and published (`DSM-00276`) is open, and so is a Docker image.
- **Exposure and TLS.** Whether Aegis listens on the LAN only or on the internet, the default `HOST`, the default port, and whether Aegis terminates TLS itself.
- **Backup scopes.** The earlier design names four scopes (economy files, persistence storage, configuration, full install and database). The backlog names three (profiles, configs, full install, `DSM-00218`). They differ.
- **Update signing.** Archives are checksummed (SHA-256) and signed (`DSM-00276`, `DSM-00279`). The signature scheme and key handling are not chosen.

## 4. Appliance layout

Built (`DSM-00271`, `DSM-00272`): `pnpm build:package` makes `release/aegis-<version>-<windows|linux>-x64/` for the host operating system (`scripts/package.ts`). There is no cross-build and no archive. The code is disposable and the data is kept. Operator steps are in [getting started](../engineering/getting-started.md#package-install-run-stop-variables).

```text
<install root>/
├── bin/                # aegis.cmd or aegis.sh, and the bundled Node runtime
├── app/                # the application: server bundle, built web app, production node_modules
├── service/            # Windows only: WinSW and its definition
├── logs/               # service logs; created by `service install`
├── aegis.conf          # settings, written by the operator
├── manager-data/       # database, backups, server log archives (later update staging); kept across updates
├── LICENSE             # the Aegis license
└── THIRD-PARTY-NOTICES.txt  # licenses of the third-party software in the package
```

Reasons the design gives for a directory and not a single executable:

- **`noexec` temp folders.** Hardened Linux hosts mount `/tmp` with `noexec`, and self-extracting executables unpack there.
- **Native module.** `better-sqlite3` is a compiled `.node` file that the loader needs as a real file.
- **Small updates.** The updater can replace `app/` alone while the Node version stays the same.
- **Safe state.** Replacing code cannot delete the database or the backups.

The launcher is a script, `bin/aegis.cmd` or `bin/aegis.sh`, not a native `aegis.exe`. Without arguments it runs Aegis in the foreground. Arguments are a command (`reset-password <username>`, `service install|uninstall`, `help`), handled in `apps/server/src/cli/`. It sets `NODE_ENV=production` and `AEGIS_PACKAGE=1`. A package reads `aegis.conf` (`apps/server/src/config/config-file.ts`): environment over file over default, `DSM_DATA_DIR` defaulting to the package's `manager-data`. Use the name `aegis`, not `dsm`.

How the package is made:

- Node is one exact version, pinned with its SHA-256 values in `scripts/node-runtime.json`.
- Server dependencies are those of `apps/server/package.json`, installed with `pnpm deploy` from the lockfile without install scripts. `node-pty` is in the Windows package only.
- `THIRD-PARTY-NOTICES.txt` is generated for each package (`scripts/notices.ts`): from `app/node_modules`, from the packages in the web bundle, and from a fixed list of code that the build emits or that ships inside another package. The build fails if a component has no license text.
- CI builds and smoke-tests both packages (`package.yaml`) and uploads nothing.

Not verified: a clean Windows without the Visual C++ runtime (the native binaries name no `vcruntime` or `msvcp` DLL), DayZ surviving a closed console window, Steam Guard through the packaged `node-pty`, and antivirus or SmartScreen reactions.

### Services

**Windows (built, `DSM-00273`; checked live, limits in `TD-SRV-038`).** `aegis service install|uninstall` (`apps/server/src/services/host/windows-service.ts`), operator steps in [getting started](../engineering/getting-started.md#windows-service).

- WinSW 2.15.0, pinned in `scripts/winsw.json`, ships as `service/aegis-service.exe` with a static XML (`scripts/launcher/aegis-service.xml`).
- The service runs as LocalSystem (owner decision). Install therefore gives the package and data folders to Administrators and SYSTEM only, and refuses a folder that holds a link, because `icacls /T` follows junctions.
- A stop sends Ctrl+C to Aegis alone (`stopparentprocessfirst`), then WinSW ends the processes it finds by parent pid. A direct child is ended even when detached, so under the service (`AEGIS_SERVICE=1`) Aegis starts DayZ through a `node` launcher that exits at once (`libs/platform/src/lib/process/orphan-launcher.ts`). Such a process has no exit code; the liveness poll detects its end. A console run spawns DayZ directly.

**Linux (not built, `DSM-00274`).** A generated systemd unit with `KillMode=process`, so a restart leaves the DayZ process running.

## 5. Self-updater

The flow in `DSM-00145`:

1. The `/settings/app` page shows whether a newer release exists on GitHub Releases (`DSM-00277`).
2. **Apply** downloads the bundle into `manager-data/staging`, verifies the SHA-256 checksum and the signature (`DSM-00278`, `DSM-00279`).
3. Aegis takes a snapshot of the SQLite database (`DSM-00280`): a WAL checkpoint, then the SQLite online backup API.
4. Aegis starts a detached swap helper, announces the restart over SSE and exits cleanly.
5. The helper waits for the old process to end, moves `app/` aside, puts the new `app/` in place and restarts the service (`DSM-00281`).
6. The browser shows a blocking overlay (`DSM-00282`, `DSM-00283`), polls `GET /api/v1/health` with `no-store` about every 1.5 s, and reloads when the health answer reports the new version.
7. If the new version fails its health check, the old `app/` and the snapshot come back (`DSM-00284`).

Windows and Linux differ because Windows locks files that are in use. Windows needs the detached helper (a script that waits for the pid to exit, then swaps the folders). Linux can swap the folder or a symlink atomically while the process runs.

Facts about the code that this plan must take into account:

- **The health endpoint returns the version.** `GET /api/v1/health` returns `status`, `uptime`, `timestamp` and `version` (bare, for example `0.5.0`). The web app knows its own version as `APP_VERSION`, with a `v` prefix.
- **Migrations are not all additive.** The design says migrations must only add, so a rollback stays possible. Existing migrations already change data (`0008` normalizes roles and paths) and drop a column (`0009` drops `launch_parameters`). A rollback therefore relies on restoring the snapshot, not on the old code reading the new schema.
- **A copy of the database is made before a start upgrades it** (`DSM-00411`). There is no scheduled or on-demand database backup. See [persistence](persistence.md#5-backups).

## 6. Backups

`DSM-00118` and its items (`DSM-00214` to `DSM-00220`): create an on-demand backup, list, download and delete backups, choose a scope, restore, and keep only the last N backups per server.

The restore rules from the earlier design, which still hold:

1. **Stop the server first.** DayZ writes its persistence on shutdown, so restoring over a running server corrupts it. If the server runs, Aegis stops it through RCON `#shutdown` and waits for the exit.
2. **Safety copy.** Before extracting, Aegis zips the files it is about to overwrite.
3. **Atomic extraction** with path-traversal guards in the archive reader.
4. **Record** who restored what, with the archive checksum (the restore must write to the audit log, see the [backend](backend.md)).
5. **Broadcast** the result to the connected consoles.

Backup archives live in `manager-data/backups`. The old design listed the folder layout `economy`, `storage`, `configs` and `full`, which depends on the undecided scopes in section 3.

## 7. Other epics in this area

- **Clean install** (`DSM-00146`): install the DayZ server files with SteamCMD into an empty folder (`DSM-00285`), generate a baseline `serverDZ.cfg` and BattlEye config (`DSM-00286`), and create the server from the create dialog (`DSM-00287`). It builds on the [Steam](steam.md) runner, which cannot download yet.
- **Ports** (`DSM-00147`): refuse overlapping ports between servers (`DSM-00288`), check that ports are free before start (`DSM-00289`), and probe reachability.
- **SteamCMD health** (`DSM-00159`): let the SteamCMD path be "not configured", detect and install SteamCMD, check it at startup and before every operation, and disable Steam features with an explanation.

## 8. Order of work

The epics depend on each other:

1. The packaging items (`DSM-00271`, `DSM-00272`) are done, on top of the static serving (`DSM-00409`). The password reset CLI and the Windows service are built; the Linux service follows.
2. The first-run root setup needs the role change and belongs with the CLI, because the reset command and the setup screen both create or change the root account.
3. The updater needs the appliance layout and the database snapshot. The health `version` field is built.
4. Backups, the install wizard and the port checks are independent of the packaging and can go in any order.
