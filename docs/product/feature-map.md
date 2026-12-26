# Feature Map

|              |                                                                                                                  |
| :----------- | :--------------------------------------------------------------------------------------------------------------- |
| **Status**   | Draft for product owner review                                                                                   |
| **Verified** | Against commit `ee28fac`: web routes and server code. Where a backlog status lags behind the code, the code wins |
| **Audience** | Maintainers and AI agents                                                                                        |
| **Related**  | [Vision and scope](vision-and-scope.md), [Backlog](backlog.md)                                                   |

This map answers one question: what works today, and what does not. Statuses come from the [backlog](backlog.md) and were cross-checked against the code.

| Status          | Meaning                                                               |
| :-------------- | :-------------------------------------------------------------------- |
| **Built**       | Works end to end: API, UI and tests.                                  |
| **Partial**     | Some of it works. The _Notes_ column says what is missing.            |
| **Placeholder** | The route exists in the console but renders a `PlaceholderView` only. |
| **Planned**     | No code yet.                                                          |

## Foundation

| Capability                                     | PBI                        | Status  | Notes                                                                                                          |
| :--------------------------------------------- | :------------------------- | :------ | :------------------------------------------------------------------------------------------------------------- |
| Monorepo, tooling, CI                          | `DSM-00104`, `DSM-00129`   | Built   | Nx, pnpm, ESLint, Vitest, Husky, GitHub Actions                                                                |
| UI kit `@aegis/ui` with Storybook              | `DSM-00105`, `DSM-00106`   | Built   | `libs/ui`                                                                                                      |
| Themes                                         | `DSM-00110`, `DSM-00135`   | Built   | 12 palettes                                                                                                    |
| Splash and bootstrap continuity                | `DSM-00101` to `DSM-00103` | Built   |                                                                                                                |
| Toasts, notification centre, error translation | `DSM-00108`, `DSM-00132`   | Partial | The bell lists background events only (stop, restart and Steam sign-in failures) and keeps 50 entries per user |
| Form conventions, unsaved-changes guard        | `DSM-00137`, `DSM-00138`   | Built   | `useEditableForm`                                                                                              |
| In-app FAQ and release history                 | `DSM-00121`, `DSM-00130`   | Built   | `pnpm docs:sync`                                                                                               |
| Localization                                   | `DSM-00111`                | Partial | English and Ukrainian (R13). Polish, German, Italian and French are planned (`DSM-00327`)                      |

## Operator access

| Capability                                | PBI         | Status      | Notes                                                                                                                                 |
| :---------------------------------------- | :---------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| Sign-in, sessions, token refresh          | `DSM-00107` | Built       | No default account: the first start creates a setup account and the setup screen creates root ([vision](vision-and-scope.md#4-users)) |
| Profile, password change, active sessions | `DSM-00109` | Built       | `/profile`                                                                                                                            |
| Operators page                            | -           | Placeholder | `/settings/operators`. Root-only page to add, disable and delete admins, reset passwords and revoke sessions                          |

## Server management

| Capability                                            | PBI                         | Status  | Notes                                                                                                                                                 |
| :---------------------------------------------------- | :-------------------------- | :------ | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Register servers, validate paths, active server       | `DSM-00123`                 | Built   | `/settings/server`                                                                                                                                    |
| Process supervision, start, stop, restart, force stop | `DSM-00113` (12 of 13 done) | Built   | Open bug: `DSM-00352` (a stopping server is not kept stopping after re-adoption)                                                                      |
| Graceful stop through RCON `#shutdown`, delayed stop  | `DSM-00163`, `DSM-00167`    | Built   |                                                                                                                                                       |
| BattlEye RCON client                                  | `DSM-00161`, `DSM-00165`    | Built   | Keeps a session alive for the player list (`DSM-00166`)                                                                                               |
| Live server status in the shell                       | `DSM-00164`                 | Built   | SSE                                                                                                                                                   |
| Last exit reason on the Maintenance page              | `DSM-00350`                 | Built   | `/maintenance`                                                                                                                                        |
| `serverDZ.cfg` editor, locks, revisions               | `DSM-00124`                 | Built   | BattlEye config is generated                                                                                                                          |
| Launch parameter compiler                             | `DSM-00125`                 | Built   |                                                                                                                                                       |
| Host directory picker                                 | `DSM-00127`                 | Planned | `BrowseInput` work is parked in a git stash                                                                                                           |
| A2S query and watchdog                                | `DSM-00114`                 | Partial | Query client, live query endpoint and start readiness are built (`DSM-00189`, `DSM-00190`, `DSM-00191`). The frozen-server alert (`DSM-00193`) is not |
| Port allocation and reachability probe                | `DSM-00147`                 | Planned |                                                                                                                                                       |
| Clean-install wizard                                  | `DSM-00146`                 | Planned |                                                                                                                                                       |

## Steam and mods

| Capability                                            | PBI                        | Status  | Notes                                                                                                                |
| :---------------------------------------------------- | :------------------------- | :------ | :------------------------------------------------------------------------------------------------------------------- |
| Steam settings, interactive sign-in, credential vault | `DSM-00126`                | Built   | `/settings/steam`, Steam Guard challenge                                                                             |
| Mod list and load order (phase 1)                     | `DSM-00119`                | Built   | `/mods`. The backlog title says "key distribution", but copying `.bikey` files is planned (`DSM-00337`, `DSM-00338`) |
| Mod preset import and export                          | `DSM-00354` to `DSM-00356` | Built   |                                                                                                                      |
| Workshop download with progress, `.bikey` handling    | `DSM-00133`                | Planned |                                                                                                                      |
| SteamCMD health check and guided install              | `DSM-00159`                | Planned |                                                                                                                      |

## Monitoring

| Capability                            | PBI                        | Status      | Notes                                                                                                                                                                                                                                               |
| :------------------------------------ | :------------------------- | :---------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard                             | `DSM-00112`                | Partial     | Server header with status, address, ports and uptime (`DSM-00184`). Start, stop, restart and force-stop (`DSM-00187`), CPU and memory cards (`DSM-00185`) and the player count (`DSM-00186`). The alerts and tasks panel (`DSM-00188`) is not built |
| Shared SSE subscription               | `DSM-00115` (1 of 3 done)  | Partial     | Event replay after reconnect is planned                                                                                                                                                                                                             |
| Server logs: RPT, ADM, script, crash  | `DSM-00117`                | Built       | `/logs/rpt`, `/logs/adm`, `/logs/script`, `/logs/crash`: live tail, whole-file search, severity filters, issues summary, structured ADM events, downloads                                                                                           |
| Log rotation, archiving and retention | `DSM-00381` to `DSM-00389` | Built       | Card on `/maintenance`: policy, dry run, manual and automatic cleanup, download, restore and delete of archives                                                                                                                                     |
| Host and process telemetry, history   | `DSM-00122`, `DSM-00139`   | Partial     | Process and host CPU and memory are sampled and pushed live, the host also while the server is stopped (`DSM-00177` to `DSM-00179`). History, a selectable interval and the `/system` charts are not built                                          |
| Audit trail                           | -                          | Placeholder | `/audit`. No backlog epic found; see the open questions                                                                                                                                                                                             |

## Operations

| Capability                                 | PBI         | Status      | Notes                                                                                                                                                                        |
| :----------------------------------------- | :---------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Players workbench, kick and ban, whitelist | `DSM-00116` | Partial     | One table with filters, search, columns, kick, ban, ban list, whitelist and stored players. No broadcast or direct messages, Steam persona, player country or priority queue |
| Restart scheduler, join locks              | `DSM-00140` | Partial     | Daily restart times with countdown warnings, each can be switched off or deleted. No join lock or backup before a restart                                                    |
| Backups, restore, wipe                     | `DSM-00118` | Partial     | `/settings/backups` creates, lists and deletes verified backups of a stopped server ([backups](backups.md)). No restore, download or wipe                                    |
| Scheduled in-game broadcasts               | `DSM-00149` | Planned     |                                                                                                                                                                              |
| Automation page                            | -           | Placeholder | `/settings/automation`                                                                                                                                                       |

## Economy and world

| Capability                 | PBI         | Status      | Notes                                                                                                                                                                  |
| :------------------------- | :---------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.xml` workbench      | `DSM-00120` | Placeholder | `/economy/types`, behind the `economyWorkbench` flag                                                                                                                   |
| `cfgspawnabletypes` editor | `DSM-00120` | Placeholder | `/economy/cfgspawnabletypes`                                                                                                                                           |
| World map (tactical map)   | `DSM-00141` | Built       | `/modules/world/map` (module `world`, not in this repository): imported map packs, player positions from the ADM log or the telemetry mod, mission overlays, measuring |
| Loot heatmap               | `DSM-00142` | Built       | `/modules/world/loot` (module `world`, not in this repository): spawn density, item finder, category and usage filters, zero-spawn items, gas zones                    |

## Integrations and appliance

| Capability                                | PBI         | Status      | Notes                                                       |
| :---------------------------------------- | :---------- | :---------- | :---------------------------------------------------------- |
| Discord webhooks                          | `DSM-00143` | Placeholder | `/settings/discord`, behind the `discordNotifications` flag |
| Discord bot                               | `DSM-00148` | Planned     |                                                             |
| Packaging, services (WinSW, systemd), CLI | `DSM-00144` | Planned     |                                                             |
| In-app self-update                        | `DSM-00145` | Planned     |                                                             |
| Application settings page                 | -           | Placeholder | `/settings/app`                                             |

## Totals

The backlog holds 267 items: 93 `DONE`, 4 `TODO`, 1 `CANCELLED`, and 169 `BACKLOG`. Several epics and stories that are built, such as the log pages and the world pages, are still marked `BACKLOG` there.

## Open questions

1. **Audit trail.** `/audit` is a console route, and the vision lists an audit log, but the backlog has no epic for it. Add one, or drop the route?
2. **Operator management backlog.** The root role, first-run setup, the operators page and the root-password reset have no PBIs yet. Draft them with the refactor plan?
3. **Automation page.** What belongs on `/settings/automation` that the restart scheduler (`DSM-00140`) does not cover?
4. **Application settings.** What does `/settings/app` hold (port, retention, update channel)?
