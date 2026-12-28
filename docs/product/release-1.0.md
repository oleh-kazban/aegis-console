# Release 1.0 (community edition)

|              |                                                                                          |
| :----------- | :--------------------------------------------------------------------------------------- |
| **Status**   | Scope agreed with the product owner on 2026-12-27                                        |
| **Verified** | Planned from the README, backlog and tech debt. Not every item was checked in code       |
| **Audience** | Product owner, maintainers and AI agents                                                 |
| **Related**  | [Backlog](backlog.md), [Appliance and updater](../architecture/appliance-and-updater.md) |

## 1. Ready for production means

An operator who has no development tools can, on Windows x64 or Linux x64:

- install Aegis and run it as a service,
- sign in, and give other people their own accounts,
- upgrade without losing data,
- recover a lost password and restore a backup.

## 2. Decisions

- Operator management is part of 1.0.
- Windows and Linux ship in 1.0.
- The audit log is small: who, what, which server and when. Root reads it, records are kept 180 days. No export, no tamper evidence.
- The self-updater is not part of 1.0. An upgrade is manual.

## 3. P0: blocks the release

In delivery order. Items in one row can run together.

| Step | Items                                  | Result                                       |
| ---: | :------------------------------------- | :------------------------------------------- |
|    1 | `DSM-00409`, `00410`, `00426`          | One process serves the app, safely           |
|    2 | `DSM-00404` to `00408`                 | Operator accounts                            |
|    3 | `DSM-00411`, `00271`, `00272`, `00416` | Windows and Linux builds that upgrade safely |
|    4 | `DSM-00273`, `00274`, `00275`          | Services and password recovery               |
|    5 | `DSM-00429`, `00276`                   | Signed archives on GitHub Releases           |
|    6 | `DSM-00412`, `00413`                   | Verified on real systems                     |
|    7 | `DSM-00414`, `00415`                   | Documentation and README                     |

## 4. P1: should be in 1.0

| Area               | Items                                                                      |
| :----------------- | :------------------------------------------------------------------------- |
| Unattended running | `DSM-00417` start with Aegis, `00418` restart after a crash                |
| Audit              | `DSM-00422`, `00423`                                                       |
| Backups            | `DSM-00216` download, `00220` keep the last N, `00244` before restart      |
| Server and Steam   | `DSM-00362`, `00402`, `00341`, `00346`, `00420`, `00421`, `00425`, `00428` |
| Players            | `DSM-00196` broadcast                                                      |
| Polish             | `DSM-00403`, `00360`, `00419`, `00424`                                     |

Also before the release: the runtime dependency updates.

## 5. After 1.0

- Self-updater: `DSM-00277` to `00284`.
- Setup helpers: `DSM-00285` to `00287`, `00289`, `00290`, `00328` to `00333`.
- Features: `DSM-00391`, `00298` to `00300`, `00245`, `00200`, `00202`, `00203`, `00205`, `00180` to `00183`, `00401`.
- Languages: `DSM-00327`.
- Docker. Aegis starts DayZ as a child process, so restarting a container would stop the game server.
- Tebex and AI epics, TypeScript 7.

## 6. Open

- **Linux.** The owner has WSL, not a separate Linux host. `DSM-00413` lists what WSL cannot verify. Then the owner decides whether Linux is released as supported or as beta.
- **License.** To be decided at the end, before the release.
- **Backlog statuses.** Some built items are still marked `BACKLOG`. Check them against the code once.
- **Dialog focus.** A dialog opened with no visible focus in the Pro build. Check whether the shared `Modal` does the same in CE.
