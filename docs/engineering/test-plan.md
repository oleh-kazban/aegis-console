# Full Test Pass Plan

|              |                                                                                     |
| :----------- | :---------------------------------------------------------------------------------- |
| **Status**   | Draft for product owner review                                                      |
| **Audience** | Maintainers and AI agents                                                           |
| **Related**  | [Testing](testing.md) (test types and modes), [Tech debt register](../tech-debt.md) |

One pass over everything that is built, on the full build (`pnpm start:full`): the core plus the modules of `modules-external/build-lists/full.json`.

## 1. Isolated setup

**Run of 2026-12-26.** The product owner chose the real local app (real data folder, Steam setup and server) instead of this setup. The data folder, server settings files and missions were copied to `aegis-test/backup` first. Actions that change or delete real data, start or stop the game server, or download through Steam need the owner's approval for that run.

The pass never uses the real data folder or the real DayZ install. All test files live in `aegis-test`, next to the repository:

| Folder                       | Content                                        |
| :--------------------------- | :--------------------------------------------- |
| `aegis-test/data`            | Database, keys and setup file (`DSM_DATA_DIR`) |
| `aegis-test/server`          | The stub server registered in Aegis            |
| `aegis-test/browser-profile` | Browser profile of the visible test window     |
| `aegis-test/evidence`        | Screenshots, traces and server output          |

The stub server holds `serverDZ.cfg`, one mission folder, `keys`, `battleye`, two small mod folders, sample RPT, ADM, script and crash logs, and a `DayZServer_x64.exe` that is a text file. Start therefore fails, and no game process can run.

Steps:

1. Stop any running Aegis instance. Ports 4200 and 5000 must be free.
2. From the uppercase drive path, set `DSM_DATA_DIR` to the absolute path of `aegis-test/data` in the shell and run `pnpm start:full`.
3. Check that the log line `Data directory:` names the test folder. Stop if it does not.
4. The operator signs in with `data/setup-credentials.txt` and creates a throwaway root account.
5. Register the stub server. Leave the Steam account empty unless a Steam scenario is agreed.

After the pass: stop the processes that the pass started, then delete `aegis-test`.

**Safety rules.** Never enter a real password or API key. Never point a path field at the real install, a real SteamCMD or a system folder; hostile path input is checked for rejection only, with targets that do not exist. Do not run SteamCMD install or downloads without the operator's approval.

## 2. Feature checks

Each row is checked on the success path and, for each mutation, on one failure path. Feedback follows the [feedback contract](conventions.md#6-user-feedback-contract).

| #   | Area                  | Checks                                                                                                           |
| :-- | :-------------------- | :--------------------------------------------------------------------------------------------------------------- |
| F1  | Sign-in and setup     | Setup, sign-in, wrong password, rate limit, sign-out, remember me, deep link while signed out                    |
| F2  | Profile and sessions  | Profile save, password change, session list, revoke another session                                              |
| F3  | Servers               | Register, invalid and duplicate path, port conflicts, switch active server, edit, delete                         |
| F4  | `serverDZ.cfg` editor | Open, edit lock, validation errors, save, revisions, diff, take over                                             |
| F5  | Lifecycle             | Start failure with the stub, stop and force-stop controls while stopped                                          |
| F6  | Mods                  | Add, enable, disable, reorder, edit, delete, import, export, replace real folders, status badges                 |
| F7  | Players               | Empty and stopped states, whitelist and ban list add and remove, bulk paste                                      |
| F8  | Logs                  | RPT, ADM, script and crash pages, follow, search, large file, missing file                                       |
| F9  | Maintenance           | Backup create, restore and delete, world wipe, log rotation, archives, restart times, updates card               |
| F10 | Steam settings        | Paths, validation, diagnostics, "not configured" states                                                          |
| F11 | Modules and shell     | Modules page, menu, header menus, search, FAQ, notifications, running tasks, not-found page                      |
| F12 | Placeholders          | `/settings/app`, `/settings/automation` show a planned-feature view                                              |
| F13 | Module pages          | Each module page from the Expansion menu: detected, switched off and on, missing data, both themes and languages |
| F14 | Operators             | Root creates, disables, enables, resets and deletes an admin; admin sees no entry; copy over plain HTTP          |
| F15 | Temporary password    | Forced change at first sign-in and after reload, every address, wrong and unchanged password, sign-out           |
| F16 | Operator sessions     | Root lists and ends one and all sessions of an admin; the open browser returns to sign-in; keyboard only         |
| F17 | Audit log             | Root sees actions and sign-ins, filters and pages; admin sees no entry; no secret or unknown username is shown   |

## 3. Visual matrix

| Dimension | Values                                                                                                            |
| :-------- | :---------------------------------------------------------------------------------------------------------------- |
| Theme     | Every route in one light and one dark theme. The other themes: dashboard, mods and settings only                  |
| Language  | Every route in `en-US` and `uk-UA`: untranslated text, plural forms, dates and numbers, clipped or wrapped labels |
| Viewport  | 1440 x 900 and 390 x 844 on every route; 768 x 1024 on dashboard, mods and players                                |

Each screen is also checked for console errors, failed requests, sideways scrolling and keyboard focus.

## 4. Tabs

- **In-page tabs:** every tab list, by mouse and keyboard, on a phone width, with unsaved changes, and after a reload.
- **Browser tabs:** two tabs of one session. Sign out in one. Change theme, language and active server in one and look at the other. Save the same form in both.

## 5. Monkey checks

Time box: 10 minutes for each route group (operate, maintain, settings), then 10 minutes across all. Rapid and double clicks, random keys, Escape and Back during dialogs and requests, navigation while loading, resizing, very long and unusual input (emoji, right-to-left text, markup, `../`). Resilience: stop the daemon mid-action, start it again, go offline and back.

## 6. Simultaneous actions

Three separate browser contexts sign in to the same account. Each pair of actions is fired at the same moment.

| #   | Actions                                             | Expected                                           |
| :-- | :-------------------------------------------------- | :------------------------------------------------- |
| C1  | Two open the config editor and save                 | One holds the lock; the other gets a clear refusal |
| C2  | Two save server settings or profile                 | No silent loss without a message; no `500`         |
| C3  | Two start the server                                | One attempt; the other is refused                  |
| C4  | Two create a backup; one deletes while one restores | Single flight; no half-written or missing archive  |
| C5  | Two edit, delete and reorder the same mod           | Consistent list; the stale screen recovers         |
| C6  | One deletes the server another is editing           | A clear error, no crash page                       |
| C7  | Two register a server with the same path or ports   | Exactly one succeeds                               |
| C8  | One revokes or changes the password of the account  | The other sessions end and land on sign-in         |

## 7. Not covered by this pass

Needs a real DayZ server or Steam account: a real start, stop and restart, RCON (players, kick, ban, warnings), A2S, telemetry of a running process, Steam sign-in, downloads and updates. Also Linux, real touch devices and screen readers.

## 8. Findings and pass criteria

Each finding has an id, a severity, steps, expected and actual result, and evidence.

| Severity | Meaning                                                          |
| :------- | :--------------------------------------------------------------- |
| Critical | Data loss, security hole, or the app is unusable                 |
| High     | A feature does not work and there is no workaround               |
| Medium   | A feature works badly, or a workaround exists; contract breaches |
| Low      | Cosmetic, wording, rare edge case                                |

The pass is complete when every row above has a result (passed, failed or not run with the reason). It succeeds when no Critical or High finding is open.
