# Steam

|              |                                                                                                                                                                                                       |
| :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**   | Built for settings, the SteamCMD session, Workshop lookup, tasks, mod downloads and server updates. Live verification of the new parts is pending (section 14)                                        |
| **Verified** | Sections 1 to 7 against commit `8e0af32`. Sections 8 to 14 against commit `2cea4f7e` on branch `feature/steamcmd-mods-and-updates` (`apps/server`, `apps/web`, `libs/api-contracts`, `libs/database`) |
| **Audience** | Maintainers and AI agents                                                                                                                                                                             |

How Aegis uses Steam. Two things are involved: **SteamCMD**, the command-line client that installs and updates DayZ and Workshop content, and the **Steam Web API**, which answers questions about Workshop items. The mod rules that build on this are in the [DayZ domain](dayz-domain.md#5-mods).

## 1. What works and what does not

| Capability                                          | State                                           |
| :-------------------------------------------------- | :---------------------------------------------- |
| Steam settings (paths, account mode, credentials)   | Built, page `/settings/steam`                   |
| SteamCMD probe (diagnostics)                        | Built                                           |
| Account sign-in with a Steam Guard challenge        | Built                                           |
| Clear the stored session                            | Built                                           |
| Workshop item and collection lookup, text search    | Built (search needs the Web API key)            |
| SteamCMD health, auto-detect and guided install     | Built (section 8), not verified on a real host  |
| Background task registry with progress events       | Built (section 9)                               |
| Download, batch download and verify Workshop mods   | Built (section 10), not verified on a real host |
| `.bikey` copy into `keys/` with an ownership ledger | Built (section 10)                              |
| Check for and run a DayZ server update or verify    | Built (section 11), not verified on a real host |
| Install the DayZ server into an empty folder        | _Planned_ (`DSM-00146`, clean-install wizard)   |

The backlog items of the built rows keep their status until the product owner has tested them on a real host. Before the branch SteamCMD only ran to check that it works and to sign in. Now it also runs `+workshop_download_item`, `+app_info_print` and `+app_update`, always through the task registry or the status check (sections 9 to 11).

## 2. Settings

One row in `steam_settings` (`id = 'default'`), created at database boot by migration `0004`. Migration `0016` clears the paths `0004` guessed (see [persistence](persistence.md#3-tables)). The three paths are `null` until the admin sets them, and the page then shows "Not configured" under each unset path. PATCH accepts `null` to clear a path and refuses `""`; the page sends a path only when the admin changed it. The API never returns a secret: it returns `hasPassword`, `hasBranchPassword` and `hasSteamWebApiKey` instead.

| Setting             | Default           | Notes                                                                                                  |
| :------------------ | :---------------- | :----------------------------------------------------------------------------------------------------- |
| `steamCmdPath`      | none (`null`)     | The binary, or a folder that contains `steamcmd.exe` or `steamcmd.sh`                                  |
| `steamWorkshopPath` | none (`null`)     | Where Workshop content will be stored                                                                  |
| `steamMetaPath`     | none (`null`)     | Working directory of SteamCMD runs and the storage check. The page labels it "SteamCMD Working Folder" |
| `authMode`          | `anonymous`       | `anonymous` or `account` (a dedicated Steam account for Workshop and private branches)                 |
| `steamUsername`     | none              | Used in `account` mode. A leading `+` or a control character is refused (`fieldErrors`)                |
| Steam password      | none              | Encrypted with the vault, up to 128 characters. A line break or NUL is refused (`fieldErrors`)         |
| `gameServerAppId`   | `223350`          | The contract also names the experimental server (`1042420`)                                            |
| `workshopAppId`     | `221100`          | The DayZ game, whose Workshop is used                                                                  |
| `branch`            | `public`          | Letters, digits, `.`, `_` and `-` only                                                                 |
| Branch password     | none              | Encrypted with the vault, up to 128 characters. A line break or NUL is refused (`fieldErrors`)         |
| Steam Web API key   | none              | Encrypted with the vault, up to 128 characters                                                         |
| `sessionStatus`     | `UNAUTHENTICATED` | `UNAUTHENTICATED`, `AUTHENTICATED`, `CHALLENGE_REQUIRED` or `EXPIRED`                                  |

The vault and the key are described in [persistence](persistence.md#4-secrets-and-hashes).

### Path checks

Each path must be absolute, at most 512 characters, without `..`, null bytes or the characters `<>"|?*`. A storage path must also be writable (a temporary probe file is created and removed) and its volume must have at least 1 GB free (`INSUFFICIENT_STORAGE_SPACE`). The settings page shows the free space of the Workshop volume as a bar: red below 10 GB, amber up to 20 GB, green above (these two limits are written in the page, and the daemon has its own 20 GB warning constant). On Linux the SteamCMD binary must be executable.

## 3. The SteamCMD runner

The runner is split by responsibility in `apps/server/src/services/steam/`: `steam-runner.service.ts` (operations and sign-in), `steam-challenge.ts` (the Steam Guard challenge lifecycle: detection, code, abort, expiry), `steam-probe.ts` (probe arguments, output parsing, failure text) and `steam-password.ts` (the stored password getter).

`SteamRunnerService` starts SteamCMD with an argument array, without a shell and with a hidden window on Windows. Outside Windows each run gets its own process group (`detached`), and every stop (failure, time limit, abort, expiry) sends `SIGTERM` to the whole group. `steamcmd.sh` runs the real binary as a child, so a signal to the wrapper alone would leave it running. Windows stops the process itself (`killSteamCmd` in `steamcmd-signin.ts`). On every platform SteamCMD gets the server's environment without the Aegis secrets (`STEAM_VAULT_KEY`, `DSM_VAULT_KEY`, `SESSION_SECRET`, `DSM_ADMIN_PASSWORD`).

- **Host paths only.** `validateLexicalPath` accepts only an absolute path of the host platform: a POSIX path on Linux, a drive or UNC path on Windows. A drive or UNC path on Linux fails with `STORAGE_PATH_INVALID` and a message that names the host, before any probe or free-space read. It applies to the SteamCMD, Workshop and working folder paths. The contract trims the three paths on update, and the SteamCMD path and working-directory readers trim a value stored earlier, so the file started is the file checked. The capacity getters and the diagnostics log line still read a value stored earlier untrimmed (TD-SRV-021). A stored foreign path reports free space and capacity as unknown.
- **SteamCMD path required.** While `steamCmdPath` is unset, blank or not absolute, Clear session, Login and diagnostics answer `409 INVALID_STEAMCMD_PATH` before anything else, and the page makes those actions inert with one reason line. The path is never resolved against the Aegis working directory (`requireSteamCmdPath` in `steamcmd-paths.ts`, also called by `resolveSteamCmdBinary`, which every runner path uses).
- **Working directory.** A run starts in `steamMetaPath` when that folder exists, otherwise in the folder of the SteamCMD binary. It never starts in the Aegis working directory.
- **One job at a time.** While a probe, a login or a challenge is active, or a SteamCMD task runs (section 9), a new request fails with `TASK_CONCURRENCY_CONFLICT`.
- **One sign-in driver.** The probe and the sign-in both use `runSteamCmdSignIn` (`steamcmd-signin.ts`). It starts SteamCMD with `+login <user>` and `+quit`, never with the password.
- **Why no prompt wait.** Over a pipe on Windows SteamCMD prints no password prompt until it has read input, so waiting for `password:` would never end. On Linux it prints `password:` first; the same write works there too. When a password must be sent, the driver writes it, plus one line break, to standard input once, right after the start. When a saved session exists in a place the session check does not look, the line reaches the `Steam>` console, which ignores piped input (verified on Windows).
- **Output channels.** On Windows SteamCMD block-buffers its standard output when it goes to a pipe and flushes it only at exit, so the driver starts it there in a virtual console (`steamcmd-console.ts`, the optional dependency `node-pty`, loaded from its shipped binary with no build step). SteamCMD then prints each line at once. Input waits until SteamCMD asks for it (`password:` or `code:`), and console control codes are removed from the output. A lone `\r` ends a line as well as `\r\n` and `\n` (a trailing `\r` waits for the next chunk), because SteamCMD prints `Downloading item X ...` with no line ending and then `\rSuccess. Downloaded item X ...`. One line can still carry several events, so `parseSteamCmdProgressLines` returns every Workshop start, success and error in order and the batch handler processes each. On Linux a pipe already delivers each line at once, so the driver uses pipes and never loads `node-pty`. SteamCMD also writes most lines to its own log, `<binary folder>/logs/console_log.txt`, whatever the working directory. The driver reads both: standard output, and that log, polled every 200 ms (`steamcmd-log-tail.ts`). The log is appended across runs, so the tail starts at the file size at spawn; a log that does not exist yet is read from its start once it appears, and a smaller file is read again from the start. Each poll opens the file read-only, reads at most 64 KiB and closes it. The tail stops when the process ends. On Linux the driver tails `<binary folder>/Steam/logs/console_log.txt` (where SteamCMD's `HOME` puts it, unverified) and the Windows layout. The log path is built only from the binary folder and fixed parts. Log text is only scanned for the lines below and never logged: standard output carries the same lines. Each event (success, failure, challenge) fires once, on whichever channel shows it first. Without a log file the driver works from standard output alone.
- **Log format.** Each log line starts with `[YYYY-MM-DD HH:MM:SS] `, and `OK` sits on its own line after `Logging in user '<user>' [U:1:…] to Steam Public...` or `Waiting for user info...`. Success matches both this and the standard output form (`...OK` on the same line, `Logged in OK`).
- **Who decides.** Before an account sign-in the runner checks for a saved session (`hasSteamSession`). With a session, nothing is written and SteamCMD signs in from it. With no session and a stored password, the runner gives the driver a function that decrypts the password at that moment. `+@NoPromptForPassword 1` is added only when no password is stored. Before the start the runner also checks that the stored password decrypts and has no line break. If not, it does not start SteamCMD and reports `STEAM_LOGIN_FAILED` with the reason `The stored Steam password could not be decrypted`. A stored user name that breaks the contract rule (`isSafeSteamUsername`: a leading `+` would run as a SteamCMD command) is refused the same way before the start, in the sign-in and the account probe, with the reason `The stored Steam username is not valid. Enter the username again and save the settings`.
- **Saved session.** `hasSteamSession(dirs, username)` is true when the folder holds an `ssfn*` file, or when `config/config.vdf` lists the user name inside its `"Accounts"` block (compared without case). A `config.vdf` without that account does not count, and a read error counts as no session. The stored `sessionStatus` is not used.
- **Password handling.** The password lives in one local variable of the driver call. Output is redacted (each occurrence becomes `***`) before it reaches a log line, an event or an API response. Output after the password was written is added to the logs when the process ends, so a password split over two chunks is redacted whole. Failure lines are matched on the raw text, and a failure is not reported once the sign-in has succeeded.
- **Probe (diagnostics).** `POST /settings/steam/diagnostics` checks the three paths, then runs SteamCMD and measures the time. An unset Workshop or working folder is logged as `NOT CONFIGURED`, reports writable `false` and free bytes `null`, and does not fail the run; a set folder that is not writable does. The modal shows an unset folder as "Not configured". In `anonymous` mode it logs in as `anonymous` and may end without a sign-in. In `account` mode it logs in as the stored user. The arguments start with `+@ShutdownOnFailedCommand 1`. The result lists the checks, a `Saved session found: yes/no` line, the redacted SteamCMD output lines and the latency. `connectionSuccess` is `true` when the probe signed in, `false` when SteamCMD ran and failed, timed out or was killed (a reported sign-in failure adds a `Sign-in failed: <code>` log line), and `null` ("not checked") when no connection was tried: the SteamCMD binary is invalid, the account probe is refused (unsafe username or unusable stored password) or the process never starts. The modal shows `null` as "Not checked"; `success` is `false` for it.
- **Sign-in.** `POST /settings/steam/session/login` runs the same login without the diagnostics and keeps the process alive while a challenge is open. It answers at once, so a failure reaches the browser as the event `steam.auth.failed`. If SteamCMD cannot be started, the reason is `SteamCMD could not be started`. The busy flag is released when the SteamCMD process has ended.
- **Time limit.** The driver stops SteamCMD after 90 s and reports `STEAM_LOGIN_FAILED`. The limit is long enough for a user to approve the sign-in on a phone. Once a Steam Guard challenge appears, the challenge timer (90 s) owns the expiry: the driver only stops the process quietly, and the runner sets `EXPIRED` and sends `steam.auth.challenge.expired`. A process that ends after a challenge reports no sign-in failure, because an abort or an expiry reports its own events. After a success the driver only stops the process quietly. An anonymous probe reports a failure only in its result logs, with no status change and no event.
- **Session folder.** `getSteamSessionDirs(binaryPath, platform)` (`steam-session-dir.ts`) returns the folder SteamCMD writes its session to. On Linux SteamCMD writes it to `$HOME/Steam`, so every run gets `HOME` set to the binary folder (`runSteamCmdSignIn`) and the folder is `<binary folder>/Steam`. The user's `~/Steam`, `~/.steam` and `~/.local/share/Steam` are never used. Because the binary folder is SteamCMD's `HOME` on Linux, it must be writable by the server's user: Valve's tarball extracted into a folder that user owns works, a distribution package path such as `/usr/games/steamcmd` does not. On Windows it is the folder of the SteamCMD binary, and `HOME` is not set. When the resolved path is not a file, the function returns no folder, so Clear session removes nothing. macOS uses the Windows rule and is unverified. The session check and Clear session both use it.
- **Clear session.** `POST /settings/steam/session/clear` deletes the `ssfn*` files and `config/config.vdf` (and its `.bak`) in that folder, sets the status to `UNAUTHENTICATED` and reports the number of removed files in the message.
- **Failures.** The driver stops the process and reports one failure per run:

| Code                      | Cause                                                                                                                                                               |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `STEAM_PASSWORD_REJECTED` | SteamCMD printed `Invalid Password`                                                                                                                                 |
| `STEAM_LOGIN_FAILED`      | Another `ERROR (<reason>)` or `FAILED (<reason>)` line, also when it arrives in two pieces: the reason is the text in the brackets, if it is a known reason (below) |
| `STEAM_LOGIN_FAILED`      | A wrong Steam Guard code: `That Steam Guard code was invalid.` or `Two-factor code mismatch`, which is also the reason                                              |
| `STEAM_LOGIN_FAILED`      | An account sign-in ended with no success, no failure line and no Steam Guard challenge: `SteamCMD ended without signing in (exit code N)`                           |
| `STEAM_LOGIN_FAILED`      | The time limit passed: `SteamCMD did not finish signing in. If a saved session exists, clear it and sign in again.`                                                 |

Known bracket reasons: `Rate Limit Exceeded`, `Account Disabled`, `Account Logon Denied`, `Invalid Login Auth Code`, `Expired Login Auth Code`, `Service Unavailable`, `Timeout`, `No Connection`, `No cached credentials and @NoPromptForPassword is set`. Any other text becomes `SteamCMD reported a sign-in error`, so a secret that SteamCMD echoes inside the brackets never leaves the driver. Only `Rate Limit Exceeded`, `Account Disabled` and `No cached credentials and @NoPromptForPassword is set` come from observed behaviour and the specs. The other six names are not verified against real SteamCMD output. A real reason that is missing from the list shows the generic text, which leaks nothing and only gives less detail. The list grows from live runs.

The driver learns every line written to SteamCMD's standard input (the password, then any Steam Guard code) and replaces it with `***` in the logs and in the result output.

Each failure sets the status to `UNAUTHENTICATED` and sends `steam.auth.status` and `steam.auth.failed` with `{ code, reason? }`.

Verified on Windows (2026-12-08 and 2026-12-09): a full Steam Guard email sign-in through Aegis (the dialog appeared 3.8 s after the click, the code entered in it signed in, and success was read from the log); the first start, where SteamCMD updates itself and signs in anonymously in one run; a sign-in from a cached session; Clear session on real files; a Steam Guard email code written to standard input after the prompt appeared is accepted. Verified on Windows (2026-12-10) with the virtual console: a sign-in with phone approval through Aegis, and an anonymous sign-in. Verified on Linux (WSL): standard output arrives line by line over a pipe. Not verified: a Steam Guard email sign-in through the virtual console; sign-in with an account on Linux (log location, prompts); whether SteamCMD prompts again or exits after a wrong code (Aegis ends the sign-in either way).

The log file also keeps the Steam user name, and whatever SteamCMD echoes, on disk outside Aegis's control.

## 4. Steam Guard challenge

```text
Browser                         Daemon                              SteamCMD
  │ POST session/login            │                                    │
  │ ─────────────────────────────►│ spawn +login user +quit            │
  │                               │ no saved session: write the stored │
  │                               │ password to stdin ────────────────►│
  │                               │◄── "Enter your Steam Guard code:" ─│
  │◄─ SSE steam.auth.challenge ───│  (challengeId, type, 90 s)         │
  │ POST challenge/respond        │                                    │
  │ ─────────────────────────────►│ write the code to stdin ──────────►│
  │                               │◄── "Logged in OK" ─────────────────│
  │◄─ SSE steam.auth.status ──────│  status AUTHENTICATED              │
```

- **Detection.** The runner matches SteamCMD's output and log file (section 3): the email prompt `Steam Guard code:` and the mobile authenticator prompt `Two-factor code:` give the type `OTP_CODE`, and the status becomes `CHALLENGE_REQUIRED`. Success matches as in section 3.
- **Phone approval.** An account with the Steam mobile authenticator is asked to approve the sign-in in the Steam app. SteamCMD prints `Please confirm the login in the Steam Mobile app on your phone.` to its console, not to its log file. This gives the type `MOBILE_PUSH`: the dialog asks the user to approve, and closes when the sign-in succeeds. There is nothing to type.
- **Answer.** The code is five uppercase letters or digits (the contract checks it, and the web field removes anything else). It is written to SteamCMD's standard input.
- **End.** Abort (`challenge/abort`) stops the process, stores the status `UNAUTHENTICATED`, and sends `steam.auth.status` (`UNAUTHENTICATED`) and `steam.auth.challenge.expired`. After 90 s without an answer the challenge expires, the status becomes `EXPIRED`, and both events are sent.
- **Who sees it.** The events go to every connected operator through the broadcast hub, and any signed-in operator can answer.
- **In the browser.** `SteamGuardProvider` (mounted in the signed-in shell) receives the challenge on the shared realtime stream. It opens `SteamGuardChallengeModal` on any page as soon as the challenge arrives, with a countdown; closing the dialog cancels the sign-in. A challenge that ends by `steam.auth.challenge.expired` or by the local timeout (not by an abort, a status change or a failure) raises a red toast and a bell entry (`steam.auth.expired`). `useSteamAuthChallenge` reads that state ([frontend](frontend.md#8-realtime)).

| Event                          | Payload                                                                            |
| :----------------------------- | :--------------------------------------------------------------------------------- |
| `steam.auth.status`            | `{ status }`                                                                       |
| `steam.auth.challenge`         | `{ challengeId, type, timeoutSeconds, createdAt }`                                 |
| `steam.auth.challenge.expired` | `{ challengeId }`                                                                  |
| `steam.auth.failed`            | `{ code, reason? }` (`reason` only for `STEAM_LOGIN_FAILED`, up to 200 characters) |

On `steam.auth.failed` the hook shows a red toast and the page shows the reason next to the session status until the next sign-in. The reason is not stored: a browser that was not connected sees the `Unauthenticated` tag on its next load.

## 5. Workshop through the Steam Web API

`SteamWorkshopService` calls three endpoints on `api.steampowered.com`, each with a 10 s timeout:

| Endpoint                                      | Used for                             | Key needed |
| :-------------------------------------------- | :----------------------------------- | :--------- |
| `ISteamRemoteStorage/GetPublishedFileDetails` | Details of items, 50 per request     | No         |
| `ISteamRemoteStorage/GetCollectionDetails`    | The items of a collection, up to 200 | No         |
| `IPublishedFileService/QueryFiles`            | Text search in the DayZ Workshop     | Yes        |

- **Lookup** (`POST /workshop/lookup`) takes a Workshop id or a URL. A URL is accepted only on `steamcommunity.com`. An id is 1 to 20 digits. A collection is expanded to its items.
- **Search** (`GET /workshop/search`) needs the Web API key and fails with `STEAM_WEB_API_KEY_REQUIRED` without it. The key is decrypted for the request and sent to Steam as the `key` query parameter, as the Steam API requires.
- **Update check** compares the item's last update time at Steam with the time stored for the mod ([mods](dayz-domain.md#5-mods)).
- **Errors** are `STEAM_WORKSHOP_INVALID_INPUT`, `STEAM_WORKSHOP_NOT_FOUND` and `STEAM_WORKSHOP_API_ERROR`, each with an HTTP status.

## 6. Settings page (`/settings/steam`)

`SteamSettingsView` is one form on `useEditableForm`: the SteamCMD, Workshop and meta paths, the auth mode (anonymous, or an account with user name and password), custom branch and branch password, the app ids, and the Web API key. A password or key field left empty keeps the stored value, and the page has explicit actions to change a password or to clear the key on save. The meta path field is labelled `SteamCMD Working Folder`. The page also shows the sign-in failure message (`role="alert"`) and the session status tag (`Authenticated (Token Cached)`, `Steam Guard 2FA Pending`, `Session Expired`, `Unauthenticated`), the storage bar, the diagnostics modal and the Steam Guard modal.

## 7. Web and server drift check

Compared on 2026-11-24:

- **Consistent:** the session statuses, the challenge types, the code format (5 uppercase letters or digits), the events and the settings fields all come from `libs/api-contracts`. The web status labels cover all four statuses.
- **Written more than once:** the 90 s challenge timeout (contract default, daemon constant, web fallback), and the path rules (TD-13).
- **App ids:** the contract names the stable and experimental server ids, but the page offers free numeric inputs.

## 8. SteamCMD health, detect and install

Only `root` and `admin` accounts exist as operators (the short-lived `setup` account never reaches these routes), so every operator can read the health, and the admin routes below need the `admin` or `root` role.

- **Health.** `GET /settings/steam/health` (any signed-in operator) returns `{ status, configuredPath, resolvedPath, workshopPathConfigured, reason, checkedAt }`. The status is `ready`, `not_configured`, `not_found` or `not_executable`. The check is cheap: it resolves the path and tests that the file exists and, outside Windows, that it is executable. It never starts SteamCMD, which would self-update. The result is cached. It is refreshed at daemon start (`onReady`), after a settings save and after an install.
- **Preflight.** Every SteamCMD operation (download, verify, update) calls `assertReady` first. It re-checks the disk and answers `409 INVALID_STEAMCMD_PATH` when the binary is gone.
- **Detect.** `POST /settings/steam/detect` (admin) lists candidate binaries. The sources are `managed` (the folder Aegis installs into), `path`, `default` install locations and `steam_library` (library folders from `libraryfolders.vdf`). The response is `{ candidates }`. Nothing is saved.
- **Install.** `POST /settings/steam/install` (admin) downloads Valve's archive (`steamcmd.zip` on Windows, `steamcmd_linux.tar.gz` on Linux) into the managed folder, saves the binary as `steamCmdPath`, refreshes the health and answers `{ success, installedPath, health }`. Rules:
  - The archive is at most 50 MiB and the download times out after 60 s. Extraction stops at 256 MiB, and at 10 000 entries for both the zip and the tar path (the zip check runs before inflating, the tar check runs per entry before it is written to the staging folder).
  - The extractor refuses an entry that leaves the target folder (zip-slip), an absolute or reserved Windows name, and any tar entry that is not a regular file or folder (symlinks, device nodes).
  - The files are extracted into a staging folder next to the target. Only when `steamcmd.exe` or `steamcmd.sh` is there does the staging folder replace the managed folder. The swap order is: re-check that no SteamCMD task runs, rename the old managed folder aside, rename the staging folder in, delete the old folder. If the second rename fails, the old folder is renamed back. A failure removes the staging folder. A reinstall replaces the whole folder, so the saved Steam sessions in it (`ssfn*`, `config/config.vdf`) are lost and the next account sign-in asks for the password again.
  - On Linux the binary is made executable (`0700`).
  - It is refused with `409 TASK_CONCURRENCY_CONFLICT` while another install, a sign-in or probe, or a SteamCMD task runs, because the install replaces the folder those use. The install holds the runner lock for its whole run, so a sign-in, probe or SteamCMD session started meanwhile is refused with the same code.
  - Failures are `STEAMCMD_INSTALL_FAILED` with `502` (download, archive size, unsafe or corrupt archive), `500` (extraction error, no managed folder configured) or `400` (a host that is not Windows or Linux).

## 9. Background tasks

Long SteamCMD work runs as a task in `BackgroundTaskRegistry` (`services/tasks/task-registry.service.ts`). The registry is in memory: a restart forgets all tasks.

- **Single flight.** One SteamCMD task runs at a time, across every server. A second start fails with `409 TASK_CONCURRENCY_CONFLICT` and the label of the running task. A start is also refused with that code while the runner is busy (an update-status query, sign-in, probe or install), so a task never fails later for that reason. Right before a task registers (no `await` in between), the start re-reads the server row and the sibling-server check and refuses with `409 SERVER_RUNNING_CONFIG_LOCKED` when a server became active during the awaited health check. The sign-in, probe and install also refuse while a task runs, and a task refuses while they run (section 3).
- **Task fields** (`BackgroundTaskDto`): `id`, `kind` (`mod_download`, `mod_batch_download`, `mod_verify`, `server_update`, `server_verify`), `serverId`, `label`, `state` (`running`, `succeeded`, `failed`, `cancelled`), `progress` (`percent`, `phase`, `currentItem`, `currentIndex`, `completedItems`, `totalItems`, `items`), `message`, `errorCode`, `partial` (optional; true when a succeeded run finished only some of its items), `startedAt`, `finishedAt`. A failed task carries the error code of the failure (`INTERNAL_SERVER_ERROR` when it has none).
- **Per-mod results.** A mod task carries `progress.items`, at most 500 entries, one per mod, keyed by Workshop id: `modId`, `workshopId`, `name`, `stage` (`queued`, `downloading`, `linking`, `keys`, `done`, `failed`), and for a finished mod `outcome` (`done` or `failed`) plus, for a failure, `failedAtStage`, `reasonCode` and `reason` (at most 300 characters). Every item that left `queued` also has `stageStartedAt` (ISO time of its last stage change). `progress.currentIndex` is the 1-based position of the mod being processed. The list is optional, so an old client still parses the task. The reason holds no absolute path and no secret. `reasonCode` is a plain string, not an API error code.
- **Workshop ids.** A mod task also records the Workshop ids it writes. They are kept inside the registry and are not part of the DTO. They block a delete of the Workshop cache and a start of any server that uses them (section 13).
- **Routes.** `GET /api/v1/tasks` lists the tasks, newest first, for any signed-in operator. `POST /api/v1/tasks/:taskId/cancel` (admin) aborts a running task and answers `{ success: true }`. A task that is unknown or no longer running answers `404 VALIDATION_FAILED`.
- **Cancel.** Cancel aborts a signal. The SteamCMD process is stopped, the task ends as `cancelled` and the single-flight lock is released. A cancelled task is not an error.
- **History.** The registry keeps the 30 newest tasks and drops the oldest finished ones. Closing the daemon aborts every running task.
- **Event.** `task.progress` carries `{ task }` and is sent when a task starts, changes phase, ends, and at most every 150 ms for progress inside a phase. When an update is skipped by that throttle, one trailing broadcast (an `unref`'d timer, cleared when the task ends and on close) sends the latest state after the window, so a stage change before a long silence is not lost.
- **Timeouts.** A SteamCMD session (`runSteamCmdSession`, `steamcmd-session.ts`) has two phases. Until the sign-in succeeds, 90 s apply. After it, a task is stopped when SteamCMD prints nothing for 5 min (the timer restarts on every output line). A stall ends the task as failed (`STEAM_LOGIN_FAILED`, `SteamCMD stalled without output.`). The session also keeps the Steam Guard challenge, the Windows virtual console, the Linux process group, the log tail and the secret redaction of section 3, and keeps at most 256 KiB of output.

## 10. Mod downloads, linking and keys

Routes under `/api/v1/servers/:id/mods`, all `admin`. All answer `202 { task }` except `POST /replace-real-folders`, which answers a synchronous `200` with per-mod results:

| Route                   | Body                                                       | Task kind            |
| :---------------------- | :--------------------------------------------------------- | :------------------- |
| `POST /:modId/download` | none                                                       | `mod_download`       |
| `POST /download-batch`  | `{ scope: 'missing_and_outdated' \| 'selected', modIds? }` | `mod_batch_download` |
| `POST /verify`          | `{ modId? }` (default: every enabled Workshop mod)         | `mod_verify`         |

`DELETE /:modId?deleteCache=true` removes a mod and, when asked, its Workshop cache (see below).

- **Preconditions.** The server must not be active (`409 SERVER_RUNNING_CONFIG_LOCKED`). SteamCMD must be ready (`409 INVALID_STEAMCMD_PATH`). The Workshop path must be set (`409 STEAM_WORKSHOP_PATH_NOT_CONFIGURED`). Another server that uses one of the Workshop ids must not be active, because the cache is shared (`409 SERVER_RUNNING_CONFIG_LOCKED`). Only Workshop mods can be downloaded (`400 VALIDATION_FAILED`), and an empty batch is refused the same way.
- **Session.** One SteamCMD run per task: `+force_install_dir <workshop path>`, `+login`, one `+workshop_download_item <workshopAppId> <id>` per mod (with `validate` for a verify), `+quit`. The log lines drive the progress and the per-mod result.
- **After each mod.** When SteamCMD reports a mod as done, Aegis checks `meta.cpp` (a `publishedid` that differs from the expected id is refused), links the folder, copies the keys of an enabled mod and saves the sync time. A failure in these steps is recorded for that mod and the run goes on.
- **Progress.** SteamCMD prints no byte progress for Workshop items, so Aegis reads no folder and runs no size poller. The task `message` is `Downloading N of X mods: <name>` (`Verifying ...` for a verify) when a mod starts, then `Completed i/X: <name>`. `percent` is size-weighted by completion (`ModBatchProgress`, `mod-batch-progress.ts`): the weight of settled mods (done or failed) over the weight of all mods. A mod weighs the byte count of its `Success. Downloaded item ... (<bytes> bytes)` line, else `server_mods.size_bytes`, else the average of the known weights; with no known weight the ratio is `settled / total`. The value is floored, held to 0..99 while the task runs, never decreases, and the registry sets 100 only when the task succeeds. It is `null` only for an empty batch. A mod has no percentage of its own: it has a stage and `stageStartedAt`.
- **Linking** (`mod-link.service.ts`). The server's `@folder` is a link to `<workshop path>/steamapps/workshop/content/<workshopAppId>/<id>`: an NTFS junction on Windows, a symlink on Linux. A real directory at that place is never overwritten or deleted (`409 MOD_ALREADY_INSTALLED`, thrown as `ModLinkError`, which the task records as the reason code `REAL_FOLDER_EXISTS`); only an existing link is replaced. Removing a mod unlinks only a link. The link must stay inside the install folder. On Linux, the file and folder names of the downloaded content are changed to lower case first; two names that differ only by case stop the step with an error.
- **Outcome.** The task succeeds when every requested mod reports success, even if SteamCMD exits with a non-zero code afterwards. If some fail, the task still succeeds when at least one mod succeeded, and the message gives the counts and one line per distinct reason, most mods first, at most five lines: `6/31 mods installed; 25 failed.` then `25 mods: a real folder already exists in the server folder (back up and replace to fix) — A, B, C and 22 more`. A line lists up to three names. Mods that differ only by reason text (`LINK_FAILED`, `KEYS_FAILED`, `STEAMCMD_ITEM_ERROR`, `STEAMCMD_EXIT`) form separate lines; the fixed reasons form one line per code. The task carries `partial: true`. It fails with `STEAM_WORKSHOP_API_ERROR` when none succeeded, with `Failed to download mod(s):` and the same lines. A mod SteamCMD never reported on is failed as `STEAMCMD_EXIT` (`SteamCMD exited with code N`) or `NO_RESULT`. Sign-in failures and a stall fail the task with the sign-in code.
- **Changes during a run.** While a task writes a Workshop id, `DELETE /:modId` and any enable or disable of that Workshop mod answer `409 TASK_CONCURRENCY_CONFLICT`. As a second guard, the per-mod finish step re-reads the mod row and records the mod as failed (`MOD_REMOVED`, `the mod was removed or disabled during the run`) when it is gone, or was enabled at the start and is disabled now.
- **Reason codes.** `REAL_FOLDER_EXISTS`, `CONTENT_MISSING`, `META_MISMATCH`, `MOD_REMOVED`, `LINK_FAILED`, `KEYS_FAILED`, `STEAMCMD_ITEM_ERROR`, `STEAMCMD_EXIT`, `NO_RESULT` (`MOD_FAILURE_REASON_CODES` in `task.contract.ts`).
- **Logging.** When the run reached a verdict (not cancelled, no sign-in failure), `app.log` gets one `warn` per failed mod (`taskId`, `serverId`, `modId`, `workshopId`, `modName`, `stage`, `reasonCode`, `reason`, `detail`, and the exit state `code`, `cancelled`, `stalled`) and one `info` summary per task (`done`, `failed`, `kind`). A stalled run logs the `warn` of each mod that failed before the stall, plus the summary. `detail` holds the raw error or the path; the DTO never does. Logs hold no password, vault key or command line.
- **Disk status.** The mods list shows an install status per mod from the disk (`installed`, `missing`, `broken_link`, `key_missing`, `real_folder`). `real_folder` applies to Workshop mods only (local mods are real folders by design): the `@folder` is a directory, not a link or junction. It is checked before `key_missing`, so a real folder hides a missing key until it is replaced. "Download all" still treats a real folder as present, so it retries one only when outdated.
- **Back up and replace.** `POST /api/v1/servers/:id/mods/replace-real-folders` (admin, body `{ modIds }`, 1 to 200 uuids) answers a synchronous `200 { results[], task?, downloadError? }` (`ModReplaceService`, `mod-replace.service.ts`). Each result has `outcome` (`replaced`, `awaiting_download`, `skipped`, `failed`), `backupName` (a sibling folder name, never a path), `reasonCode` and `reason`. For each real folder Aegis renames `@X` to `@X.bak-yyyymmdd-hhmmss` (server local time; `-2` to `-99` when the name is taken), then links the Workshop content, copies the keys of an enabled mod and saves the sync time. Only `rename` and the link call are used: nothing is deleted or overwritten. A mod without Workshop content stays backed up (`awaiting_download`) and one `mod_batch_download` task starts for those mods (`task`); if it cannot start, `downloadError` says why and the backups stay. A link or key failure before the link exists renames the backup back; if the rename back fails the reason names the backup. A mod that is a link, missing, a file, not on the server, or not a Workshop mod is `skipped` (`NOT_A_REAL_FOLDER`, `MOD_NOT_FOUND`, `NOT_WORKSHOP`). A folder name that fails validation or is not a direct child of the real install path is `failed` (`STORAGE_PATH_INVALID`) with no rename. Errors: `404 SERVER_NOT_FOUND`, `400 VALIDATION_FAILED`, `409 SERVER_RUNNING_CONFIG_LOCKED`, `409 TASK_CONCURRENCY_CONFLICT`, `409 STEAM_WORKSHOP_PATH_NOT_CONFIGURED`, and `409 INVALID_STEAMCMD_PATH` only when a download is needed. The server state and the runner are checked synchronously, with no `await` before the last rename. Failures log a `warn` with the fields above (`taskId` is `null`).

### The key ledger

Migration `0025_server_mod_keys` adds `server_mod_keys`: one row per `(server, mod, key file)` with the key name, its lower-case form, the path inside the mod, the SHA-256 and the copy time (unique on server, mod and lower-case name). Rows cascade with the server and the mod.

- Keys are copied after a download of an enabled mod and when a mod is enabled. They are removed when a mod is disabled or removed.
- A mod's `*.bikey` files are found in its `keys/` or `key/` folder (case-insensitive, regular files only) and copied into `<install>/keys/`.
- **External keys are protected.** A file that exists in `keys/` and has no ledger row (a vanilla key or one the operator placed) is never overwritten or removed. It is reported as skipped.
- **Reference counting.** Two enabled mods may ship the same key name. The file is removed only when no other enabled mod has a ledger row for it. A key a mod no longer ships is pruned the same way. Removing a mod removes its rows and the files nobody else needs.
- The ledger decides which keys the disk status expects (`key_missing`). A key file is deleted only after its path was checked to be inside `keys/`.

## 11. Server updates

Routes under `/api/v1/servers/:id`:

- `GET /update-status` (any operator, query `refresh`) returns `{ status, appId, branch, installedBuildId, latestBuildId, installedUpdatedAt, checkedAt, reason }`. `status` is `up_to_date`, `update_available` or `unknown`. The installed build comes from `steamapps/appmanifest_<appId>.acf` in the install folder. The latest build comes from SteamCMD `+app_info_update 1 +app_info_print <appId>` for the configured branch.
- `POST /update` (admin, body `{ mode }` with `update` or `verify`) answers `202 { task }`. The task kinds are `server_update` and `server_verify`. It runs `+force_install_dir <install path> +login ... +app_update <appId> [-beta <branch> [-betapassword <pw>]] [validate]`.

Rules:

- **Stopped server only.** A running, starting or stopping server is refused with `409 SERVER_RUNNING_CONFIG_LOCKED`.
- **Throttled status.** A check is served from a cache for 5 min. `refresh=true` forces a new SteamCMD query, but not within 30 s of the last one. While any SteamCMD work runs, the check never starts SteamCMD: it serves the cached build, or reports `unknown` with the reason `SteamCMD is busy; the latest build is not known yet.` A finished update clears the cache entry.
- **`serverDZ.cfg` protection.** Before `app_update` the file is backed up (into the config backup folder) and its bytes are kept. After the run, on every outcome including a throw from the runner, the original is written back if the update changed or removed it. If the backup fails, SteamCMD is not started. If the restore fails, the error names the backup path. The task message says when the file was restored. To keep the restore from replacing an operator edit, saving, restoring a revision or creating `serverDZ.cfg` in the config editor is refused with `409 SERVER_STEAMCMD_TASK_RUNNING` while a SteamCMD task targets the server (the web shows the red error toast).
- **Failed status lookups** are cached for 30 s like successes (reason and time), so `refresh=true` within 30 s of a failure returns the cached failure and starts no new sign-in.
- **Branch password.** A non-public branch is checked with `isSafeSteamArg` (name and password) before the start.

## 12. Web behavior

- **Task end toast.** `applyTaskProgress` (`core/realtime/task-progress.realtime.ts`) updates the `['tasks']` query from each `task.progress` event. When a task ends as `succeeded` or `failed` it shows one toast, green, red, or a warning for a `partial` run, with the task message (once per task id and per tab; every connected operator sees it). The toast description keeps line breaks (`whitespace-pre-line`), so the grouped reason lines show one per line. The toast has no action button; it says what to do. A cancelled task shows none. It also refreshes the server's mods and update status.
- **Running tasks indicator.** `RunningTasksIndicator` in the header shows a spinner and, for one running mod task, `Downloading N of X mods` (`N/X` on a narrow screen); otherwise the count. Nothing shows when no task runs. Its panel lists each running task with its message, the current mod (name, stage and elapsed time such as `Downloading, 1m 20s`), a progress bar and a cancel button. The bar keeps its determinate value and the overall percent, and adds the `active` shimmer for as long as the task runs; it is indeterminate with no number only when `percent` is `null`. The elapsed time is `now - stageStartedAt` from a one-second `useNow` tick that runs only while the panel is open and a mod is current. A cancel failure raises the error toast.
- **`ProgressBar` `active`.** `libs/ui` `ProgressBar` has an optional `active` prop. It keeps `aria-valuenow` and the fill, sets `aria-busy`, and draws a moving highlight (`animate-progress-shimmer`) clipped to the fill, or across the whole track at a value of 0. It is ignored when `indeterminate` is set and is hidden under `prefers-reduced-motion`.
- **Server Updates card.** `ServerUpdatesCard` on the Maintenance page shows the installed and latest build with a status tag, a check button (`refresh=true`), an Update button and a Verify button with a confirmation. It is disabled while the server is active or SteamCMD is not ready, and shows the progress of a running `server_update` or `server_verify` task.
- **Mods page.** The mods list offers download, batch download and verify for Workshop mods, shows the disk status and the progress of the running task for the server (message, current mod with stage and elapsed time, the `active` bar). While a task runs, each mod in it shows a stage tag in the status cell (`Queued`, `Downloading, 1m 20s` for the current mod, `Linking`, `Copying keys`, `Failed` with the reason as tooltip); the tags go when the task ends. The Remove dialog (`ModsView.tsx`) shows a checkbox, `mods.remove.deleteCacheLabel`, to also delete the Workshop cache. It appears only when the server reports `canDeleteWorkshopCache` for the mod, and it sends `deleteCache`. The "started" toasts for download, batch download, verify and server update tasks are green success toasts.
- **Real folders.** A mod with `installStatus: 'real_folder'` shows a warning `Real folder` tag (tooltip `mods.diskStatus.real_folder_hint`) and, while any such mod exists, `ModsStatusBanners` shows a persistent warning banner with the count and a primary `Back up and replace...` button (survives reload; it is derived from the list, not from a task). The row menu has the same entry for that one mod. Both open `ReplaceRealFoldersDialog` (built on `Confirmation`, primary not danger): the folders to replace (first 100), the backup name pattern and a note that nothing is deleted. Confirm calls `replaceRealFolders` (admin; the Confirm button shows a spinner and is disabled while pending), closes the dialog, refetches the mods list and the tasks, and shows one toast: green when all were replaced (with `Download started for N mods.` when the response carries a task), red with one line per distinct reason (plus `downloadError` and the skipped count) when any failed or a skipped item has a reason. A request error (409, 404, 400) closes the dialog and goes through `notifyApiError`. The banner button and the menu entry are disabled while the server is active (tooltip `mods.banners.realFoldersLocked`) or a mod task runs for the server (`realFoldersBusy`). The toast has no action button. The reasons in this toast are the server's English `reason` text (TD-SRV-034).
- **Steam settings and Dashboard.** The Steam settings page (`SteamStoragePathsCard`) shows the SteamCMD health with the detect and the guided install actions. The Dashboard shows `SteamHealthBanner` when SteamCMD is not ready.
- **Strings.** Error codes map to translated messages in `en-US` and `uk-UA`. Reason strings that the server builds (the update-status busy reason and several service errors) are English only (TD-SRV-034).

## 13. Product decisions

Recorded by the product owner:

1. **Roles.** Only a root admin and an admin exist as operators; they differ only in managing admins. There is no non-admin user, so "any signed-in operator" in this document means both. The routes above that change state need `admin` through `requireAdmin`.
2. **Workshop cache.** The cache is deleted only after the task has finished. `DELETE /:modId?deleteCache=true` answers `409 TASK_CONCURRENCY_CONFLICT` while a SteamCMD task carries that Workshop id. The cache folder is deleted only when no other server mod references the id.
3. **Start and restart.** A server start (also the start phase of a restart) is refused with `409 SERVER_STEAMCMD_TASK_RUNNING` while the running SteamCMD task targets that server or writes a Workshop id of one of the server's enabled mods. The check is in `ServerLifecycleService` and reads the registry.
4. **Update status.** Refresh is throttled to one SteamCMD query per 30 s and is served from the cache while SteamCMD is busy (section 11).
5. **`serverDZ.cfg`.** It is snapshotted and restored around `app_update` (section 11).
6. **Task result.** A mod task whose mods all report success stays `succeeded` even when SteamCMD exits with a non-zero code (section 10).
7. **Failure text.** A failed batch lists failures grouped by reason, `<n> mods: <reason> — A, B, C and N more`. No toast action button: the toast says what to do.
8. **Backup errors.** `ModBackupError` (`mod-link.service.ts`) does not reuse `ModLinkError`: `ModLinkError.reasonCode` is typed to the task-contract reason enum, which has no backup codes. The replace service catches it per mod and turns it into a `failed` item, so its hard-coded status 400 never reaches a client.
9. **Replace.** A real folder is backed up, never deleted, and a mod without Workshop content is backed up and then downloaded; if the download fails the backup stays and the mod shows `missing`. The result is a synchronous `200` with one item per mod. Backups are deleted by hand.

### Error codes of this feature

| Code                                 | Status        | Meaning                                                                                               |
| :----------------------------------- | :------------ | :---------------------------------------------------------------------------------------------------- |
| `STEAMCMD_INSTALL_FAILED`            | 400, 500, 502 | The guided install failed (section 8)                                                                 |
| `STEAM_WORKSHOP_PATH_NOT_CONFIGURED` | 409           | A download or verify needs the Workshop path                                                          |
| `SERVER_STEAMCMD_TASK_RUNNING`       | 409           | A start, restart or config write is refused while a SteamCMD task changes the server's files          |
| `TASK_CONCURRENCY_CONFLICT`          | 409           | A SteamCMD task, sign-in, probe or install is already running, or the Workshop id is in use by a task |

## 14. Known gaps

- Installing the DayZ server into an empty folder through SteamCMD does not exist yet (`DSM-00146`).
- Path validation exists in several copies (TD-13), and the free-space check falls back to a fixed 100 GB when the platform cannot report it (TD-14).
- The macOS location of SteamCMD's session files is unverified; it uses the Windows rule, the folder of the binary (section 3).
- The new SteamCMD features are verified on a real Windows host only in part (download, junction, keys, verify, refusals), and a few limits are known: see [TD-SRV-031](../tech-debt.md#td-srv-031--steamcmd-mod-and-update-features-are-only-partly-verified-on-a-real-host--medium) to TD-SRV-034.
- Steam features that are not built: `DSM-00146`.
