# Backend

|              |                                                    |
| :----------- | :------------------------------------------------- |
| **Status**   | Implemented, except where a section says _Planned_ |
| **Verified** | Against commit `3ec05ee` (`apps/server`)           |
| **Audience** | Maintainers and AI agents                          |

The backend is one Fastify 5 daemon in `apps/server`. It serves the REST API under `/api/v1` and Server-Sent Events (SSE). It supervises the DayZ process, edits its configuration files, and talks to SteamCMD and the Steam Web API. The [overview](overview.md) gives the big picture; this document describes the daemon itself.

## 1. Startup and shutdown

`main.ts` loads the environment, builds the app, prepares the setup account, and listens on `HOST:PORT`.

1. `loadEnv` validates the environment with Zod (`config/env.ts`) and stops with a list of the invalid variables. `SESSION_SECRET` is optional. When set, it must be at least 32 characters. When empty, `resolveSessionSecret` (`config/session-secret.ts`) creates a random key once in `.session.key` in the data folder and reuses it. `DSM_DATA_DIR` (default `manager-data`) is resolved to an absolute path in `loadEnv`; `DATABASE_PATH` and `DSM_BACKUP_DIR` are rejected, and `config/data-dir.ts` derives every path inside the folder. `main.ts` prints a native-module load failure and any start-up error to stderr without a stack and exits with code 1. An invalid key file stops the start with an error that names the file. The variables are listed in [getting started](../engineering/getting-started.md#configuration).
2. `buildApp` (`app/app.ts`) creates the Fastify instance, the database, the services and the routes. It takes options so that tests can replace the database, the process manager, the RCON client, and the log stream. The data folder comes from `config.DSM_DATA_DIR`.
3. `prepareIdentity` (`services/identity/startup.ts`) runs after `buildApp` and before `listen`. It locks a seeded `admin` that still has the default password. With no `root` account it creates the `setup` account and `manager-data/setup-credentials.txt`, or keeps them when they are still valid, and logs the file path and the expiry time at `warn` level (never the credentials). With a `root` account it removes any leftover setup account and file and prints nothing. A failure ends the process with exit code `1`. `buildApp` creates no account and writes no file. See [persistence](persistence.md#4-secrets-and-hashes).
4. After the server is ready, `ServerLifecycleService.reconcile()` re-adopts DayZ processes that survived a restart. A failure is logged and does not stop the boot.
5. On `SIGINT` or `SIGTERM` the app closes, the database closes, and the process exits with `0`. When the app closes, only the lifecycle timers stop: DayZ processes keep running.

In production one process serves the web app and the API (see the [decision](overview.md#decided) and "Web app" in section 2).

## 2. What `buildApp` sets up

**Decorators** available to every route as `fastify.<name>`:

| Decorator                                                                       | What it is                                                                     |
| :------------------------------------------------------------------------------ | :----------------------------------------------------------------------------- |
| `db`, `sqlite`, `closeDb`                                                       | Drizzle handle, raw `better-sqlite3` handle, and the close function            |
| `sseHub`, `sseTickets`                                                          | The broadcast hub and the single-use ticket store                              |
| `lifecycle`                                                                     | `ServerLifecycleService`                                                       |
| `serverService`, `modService`, `restartScheduleService`, `steamSettingsService` | The route business rules (section 7)                                           |
| `restartScheduler`                                                              | Daily restart scheduler loop (`RestartSchedulerService`, started in `onReady`) |
| `isSessionActive(sid)`                                                          | Checks the session row and expiry, and records activity at most once a minute  |
| `authenticate`                                                                  | Route hook that requires a valid access token                                  |
| `authenticateSse`                                                               | Route hook that accepts a one-time ticket, or falls back to `authenticate`     |
| `authenticateIgnoringSession`                                                   | Route hook for logout: verifies the access token but not the session row       |

**Plugins:** `@fastify/cors` (origins from `CORS_ORIGIN`, credentials allowed), `@fastify/rate-limit` (`global: false`, so only routes that ask for a limit have one), `@fastify/sensible`, and `@fastify/jwt` (secret from `SESSION_SECRET` or `.session.key`).

**Web app:** `resolveWebDir` (`config/web-dir.ts`) turns serving on when `DSM_WEB_DIR` is set or `NODE_ENV` is `production` (then the folder is `web` next to the server build). The start fails when the folder has no `index.html`, or when it overlaps the data folder. `registerWebApp` (`app/web-app.ts`) uses `@fastify/static` with one route per file found at start; dot files are skipped. Hashed files directly in `assets/` are cached for a year, every other file is revalidated (`no-cache`). The not-found handler answers `index.html` to a `GET` or `HEAD` outside `/api` and `/assets/`, and the JSON 404 to everything else.

**Body parsing:** a custom JSON parser accepts an empty body with `Content-Type: application/json` (clients send it on `DELETE`). A body with a `__proto__` key or a `constructor.prototype` path is rejected with `400`. Invalid JSON is also a `400` (`VALIDATION_FAILED`).

**Response headers:** every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`. This includes errors, 404 and 429 answers, `/health` and the event streams. They also carry one `Content-Security-Policy` (`app/security-headers.ts`): everything from the app's own origin, no objects, no framing. Scripts allow no `'unsafe-inline'` or `'unsafe-eval'`; inline scripts of the served `index.html` are allowed by a SHA-256 hash that the server computes at start. Styles allow `'unsafe-inline'` and images allow `data:` and `blob:`. The web app switches Zod to jitless mode for this (`apps/web/src/core/zod-jitless.ts`). Aegis does not set HSTS. A reverse proxy that terminates HTTPS can add it.

**Error handler:** one app-level handler turns errors into the API error envelope (see [Errors](#4-errors)). `server-config.ts` sets its own handler for its plugin scope.

## 3. API

Routes live in `apps/server/src/routes/`, one file per area, each registered with a prefix. Every route except health, login and refresh requires a valid access token.

| Method and path                                                                                                     | Purpose                                                                                                                                                                                                                                                            |
| :------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health`                                                                                                | Liveness: `200 {status: ok}` or `503` when SQLite fails                                                                                                                                                                                                            |
| `POST /api/v1/auth/login`                                                                                           | Sign in (rate limited: 10 per minute)                                                                                                                                                                                                                              |
| `POST /api/v1/auth/refresh`                                                                                         | Exchange a refresh token for a new access token and a new refresh token (rate limited: 30 per minute)                                                                                                                                                              |
| `POST /api/v1/auth/logout`                                                                                          | End the current session: `204`, idempotent, open to every role                                                                                                                                                                                                     |
| `GET /api/v1/auth/me`                                                                                               | The current operator                                                                                                                                                                                                                                               |
| `POST /api/v1/setup/root`                                                                                           | Create the root account from the setup session (rate limited: 10 per minute)                                                                                                                                                                                       |
| `GET`, `PATCH /api/v1/profile`, `POST /api/v1/profile/change-password`                                              | Profile and password (also under `/api/v1/auth/profile`; change-password is rate limited: 5 per minute per user)                                                                                                                                                   |
| `GET /api/v1/auth/sessions`, `DELETE .../:id`, `POST .../revoke-others`                                             | List and revoke sessions                                                                                                                                                                                                                                           |
| `GET`, `POST /api/v1/servers`, `GET`, `PATCH`, `DELETE .../:id`                                                     | List, create, read, update and delete servers                                                                                                                                                                                                                      |
| `POST /api/v1/servers/:id/validate-paths`                                                                           | Check the server paths on disk                                                                                                                                                                                                                                     |
| `POST /api/v1/servers/:id/start`, `stop`, `restart`, `stop/cancel`, `force-stop`                                    | Lifecycle commands                                                                                                                                                                                                                                                 |
| `GET`, `POST /api/v1/servers/:id/restart-schedules`, `PATCH`, `DELETE .../:scheduleId`                              | Per-server daily restart schedules (host time zone)                                                                                                                                                                                                                |
| `GET /api/v1/servers/:id/launch-command`                                                                            | The compiled launch command                                                                                                                                                                                                                                        |
| `GET /api/v1/servers/:id/query`                                                                                     | Live A2S info of a running server, cached for 5 seconds, or why there is none (still `200`)                                                                                                                                                                        |
| `GET /api/v1/servers/:id/players`                                                                                   | One row per player: online over RCON `players`, stored, banned and whitelisted (admin only). When RCON gives no list it is still `200`, with the reason                                                                                                            |
| `POST /api/v1/servers/:id/players/:slot/kick`, `.../ban`                                                            | Kick or ban the player `guid` in that slot; `409 PLAYER_NOT_IN_SLOT` sends nothing (admin only)                                                                                                                                                                    |
| `POST /api/v1/servers/:id/bans`, `DELETE .../bans/:target`                                                          | Add or lift a ban in `bans.txt`; both return `reload` (admin only). The target is redacted in request logs                                                                                                                                                         |
| `POST /api/v1/servers/:id/whitelist`, `DELETE .../whitelist/:playerId`                                              | Add or remove entries of `whitelist.txt`; removing a Steam64 also removes its UID (admin only)                                                                                                                                                                     |
| `GET /api/v1/servers/:id/telemetry`                                                                                 | Latest process and host samples (up to 120); the process reading is `null` while stopped                                                                                                                                                                           |
| `GET /api/v1/servers/:id/telemetry`                                                                                 | The latest CPU and memory samples of a running server (up to 120, oldest first), empty when it is not running                                                                                                                                                      |
| `GET`, `POST`, `PUT /api/v1/servers/:id/config/server-dz`                                                           | Read and write `serverDZ.cfg`, and create it from a template (`bootstrap`, only when the file is missing)                                                                                                                                                          |
| `POST .../config/server-dz/validate`                                                                                | Validate text without saving                                                                                                                                                                                                                                       |
| `POST .../config/server-dz/lock`, `lock/heartbeat`, `lock/release`                                                  | The edit lock                                                                                                                                                                                                                                                      |
| `GET .../config/server-dz/revisions`, `.../:revisionId`, `POST .../:revisionId/restore`                             | Revision history and restore                                                                                                                                                                                                                                       |
| `POST /api/v1/servers/:id/config/battleye/sync`                                                                     | Regenerate the BattlEye RCON config                                                                                                                                                                                                                                |
| `GET /api/v1/servers/:id/mods`, `GET .../mods/export-preset`                                                        | List mods, export a launcher preset                                                                                                                                                                                                                                |
| `POST .../mods`, `mods/batch`, `mods/import`, `mods/check-updates`                                                  | Add, batch add, import and check updates                                                                                                                                                                                                                           |
| `PATCH`, `DELETE .../mods/:modId`, `PUT .../mods/reorder`                                                           | Edit, remove and reorder mods                                                                                                                                                                                                                                      |
| `GET /api/v1/servers/:id/logs/:kind`, `.../logs/:kind/stream`                                                       | Tail of a log, and a live stream (`kind` is `rpt`, `adm`, `script` or `crash`; `?file=` picks an older file; at most 5 streams per session and 20 in all, else `429 SERVER_LOG_STREAM_LIMIT`)                                                                      |
| `GET /api/v1/servers/:id/logs/:kind/files`, `.../download`                                                          | List the log files of a kind (newest first); stream one whole file as a download (admin only)                                                                                                                                                                      |
| `GET /api/v1/servers/:id/logs/:kind/search`, `.../summary`                                                          | Search a file from its end (literal or regex, severity, context; the regex runs in a worker with a time limit, a timeout returns `truncated`; a bad regex gives `400 SERVER_LOG_SEARCH_REGEX_INVALID`); group repeated errors and flag known boot and crash faults |
| `GET /api/v1/servers/:id/logs/adm/events`                                                                           | The ADM log as structured events (connects, combat, building, chat; positions only when asked)                                                                                                                                                                     |
| `GET /api/v1/servers/:id/logs/incident-export`                                                                      | Redacted snapshot of the recent RPT, script and crash logs (IPs, credentials, webhooks, home paths, Steam ids and player names removed; ADM is not included)                                                                                                       |
| `GET`, `DELETE /api/v1/servers/:id/logs/alerts`                                                                     | Recent log alerts of a server (newest first, at most 50, in memory); clear them                                                                                                                                                                                    |
| `GET /api/v1/servers/:id/logs/storage`, `POST .../logs/cleanup/preview`                                             | Size of logs, dumps and archives; dry run of the cleanup policy (admin only)                                                                                                                                                                                       |
| `GET`, `PUT /api/v1/servers/:id/logs/retention`, `POST .../logs/cleanup`                                            | Log retention policy; run the saved policy now (admin only; `409 SERVER_LOG_CLEANUP_IN_PROGRESS`)                                                                                                                                                                  |
| `GET .../logs/archives`, `GET .../:fileName/download`, `DELETE`, `POST .../:fileName/restore`                       | List, download, delete and restore daily log archives (admin only)                                                                                                                                                                                                 |
| `POST /api/v1/realtime/ticket`, `GET /api/v1/realtime/sse`                                                          | SSE ticket and the broadcast stream                                                                                                                                                                                                                                |
| `GET`, `PATCH /api/v1/settings/steam`                                                                               | Steam settings                                                                                                                                                                                                                                                     |
| `POST /api/v1/settings/steam/session/login`, `session/clear`, `challenge/respond`, `challenge/abort`, `diagnostics` | SteamCMD session and diagnostics                                                                                                                                                                                                                                   |
| `POST /api/v1/workshop/lookup`, `GET /api/v1/workshop/search`                                                       | Workshop lookup and search                                                                                                                                                                                                                                         |
| `GET /api/v1/settings/steam/health`; `POST .../detect`, `.../install`                                               | SteamCMD health (any operator), auto-detect and guided install (admin) ([Steam](steam.md#8-steamcmd-health-detect-and-install))                                                                                                                                    |
| `GET /api/v1/tasks`; `POST /api/v1/tasks/:taskId/cancel`                                                            | Background SteamCMD tasks; cancel (admin) ([Steam](steam.md#9-background-tasks))                                                                                                                                                                                   |
| `POST /api/v1/servers/:id/mods/:modId/download`, `.../mods/download-batch`, `.../mods/verify`                       | Start a Workshop mod download or verify task, `202 { task }` (admin)                                                                                                                                                                                               |
| `DELETE /api/v1/servers/:id/mods/:modId?deleteCache=true`                                                           | Remove a mod and, when asked, its Workshop cache (`409` while a task uses the id)                                                                                                                                                                                  |
| `GET /api/v1/servers/:id/update-status`; `POST .../update`                                                          | DayZ server build check (any operator) and an update or verify task, `202 { task }` (admin) ([Steam](steam.md#11-server-updates))                                                                                                                                  |

The request and response shapes are Zod schemas in `libs/api-contracts`, and the typed calls are in `libs/api-client`.

**Request validation.** Handlers parse the body, params and query with the contract schemas (`safeParse`) and answer `400 VALIDATION_FAILED` with `fieldErrors`. Only the health and auth routes also declare a Fastify JSON schema.

**Authorization.** The roles are `root`, `admin` and `setup`. `authenticate` (and `authenticateSse`) is the choke point: after it verifies the token it applies a default-deny, so only `root` and `admin` pass, and a `setup`, missing or unknown role gets `403 AUTH_FORBIDDEN_ADMIN_REQUIRED`. The only exception is the allowlist `ROLE_GATE_OPEN_ROUTES` (`GET /api/v1/auth/me`, `POST /api/v1/auth/logout` and `POST /api/v1/setup/root`). Routes that need the admin role add `requireAdmin` after `authenticate` in `onRequest`, so a denied caller gets 403 before the body is parsed. `requireRoot` (`AUTH_FORBIDDEN_ROOT_REQUIRED`) exists, but no route uses it yet.

**Sign-in protection.** `POST /api/v1/auth/login` runs `checkLogin` (`services/identity/login-attempt.ts`), which is synchronous from the lookup to the counter update.

- A login name with `@` matches the email ignoring ASCII case and surrounding spaces; an email held by two accounts matches nothing. A name without `@` matches the username ignoring ASCII case (not trimmed). If two accounts differ by case alone, only the exact spelling matches.
- Every attempt that is not delayed runs exactly one scrypt derivation: an unknown name, an ambiguous email and a locked account are checked against a dummy hash (`verifyPasswordEqualWork`, derived once at start). All of them answer `401 AUTH_INVALID_CREDENTIALS` with the same body.
- `LoginAttemptGuard` counts consecutive failures in memory. From the fifth failure the next attempt is refused for 1 s, then 2, 4, 8, 16 and 30 s. A refused attempt does no password work, even with the correct password, and neither counts nor extends the delay. A success clears the counter, and a counter with no failure for 15 minutes restarts. The table holds at most 10 000 entries and drops the entry of an unknown login name first, then the one closest to expiry.
- A known account is counted under its id, so its username and email share one counter. An unknown or ambiguous login name is counted under a hash of the name: lower-cased, and also trimmed when it is an email.
- The counters live in one process and a restart clears them. Two processes on one database are not supported. The per-IP limit of 10 per minute runs before the lookup.

**Profile email and change-password.** `PATCH /api/v1/profile` stores an email trimmed and in lower case. In one immediate transaction it checks that no other account holds the same email (ignoring ASCII case and surrounding spaces) and answers `409 AUTH_EMAIL_TAKEN` with `fieldErrors.email` if one does; nothing is written then, not even the other fields of the request. An email that is the same as the stored one after normalization is neither rewritten nor rechecked. An empty string or `null` clears the email. `POST /api/v1/profile/change-password` allows 5 calls per user per minute, counting every call, on both profile paths together. The sixth answers `429 AUTH_RATE_LIMIT_EXCEEDED`. One limiter handler (`changePasswordLimit`, created in `app.ts`) serves both paths, so they share one budget.

**First-time setup.** `POST /api/v1/setup/root` takes `{username, password, confirmPassword}` with the `Authorization` header of a `setup` session (the account from `setup-credentials.txt`, signed in through `/auth/login`). In one immediate transaction `createRoot` (`services/identity/create-root.ts`) checks that no root exists and that the caller is the unexpired `setup` account, deletes the setup account and a locked seeded `admin`, and inserts the `root` account. After the commit the route deletes the file and answers with the same body as login. If a database failure happens while the tokens are issued after the commit, the route answers `500`; the root account exists and the operator signs in normally. Refusals: `409 AUTH_SETUP_ALREADY_COMPLETE`, `401 AUTH_SETUP_SESSION_EXPIRED`, `401 AUTH_SESSION_INVALID` (caller gone), `409 AUTH_USERNAME_TAKEN` (with `fieldErrors.username`), `403 AUTH_FORBIDDEN_ADMIN_REQUIRED` for any role but `setup`, `400 VALIDATION_FAILED`. Login answers `401 AUTH_SETUP_SESSION_EXPIRED` for a setup account older than 60 minutes, and a setup session never outlives that time. The guards are in `app/role-guards.ts`; see TD-01 in the [register](../tech-debt.md).

## 4. Errors

Every error response uses one envelope, built by `sendApiError` (`utils/api-error.ts`): the HTTP status, a phrase, an `errorCode`, a message, and optional `params` and `fieldErrors`.

- The codes are the `apiErrorCodeSchema` enum in `libs/api-contracts/src/lib/error.contract.ts` (90 codes). The web app maps each code to a translated message in `apps/web/src/core/i18n`.
- Client-only conditions (timeout, network failure, unreadable body) are not server codes and never enter `apiErrorCodeSchema`. The codes `STORAGE_PATH_INVALID`, `STORAGE_PATH_NOT_WRITABLE`, `INVALID_STEAMCMD_PATH` and `INSUFFICIENT_STORAGE_SPACE` show the server message in the web toast.
- `formatZodFieldErrors` converts a `ZodError` into `fieldErrors` keyed by field name.
- An unexpected error is logged in full and answered with `500 INTERNAL_SERVER_ERROR` and a generic message, so internals never reach the client.
- Rate limiting answers `429 AUTH_RATE_LIMIT_EXCEEDED`. A delayed sign-in answers `429 AUTH_TOO_MANY_ATTEMPTS` with `params.retryAfterSeconds` and a `Retry-After` header.
- The client address is `request.ip`, for the rate limit and for the address stored with a session. Fastify's `trustProxy` comes from `TRUST_PROXY` (off by default; an address or CIDR list, or `true`), validated by `config/trust-proxy.ts` so a bad value stops the start. A session stores the address only when it is a valid IP address, otherwise `unknown`. No code reads `X-Forwarded-For` itself.
- Expired session rows are deleted when the daemon starts (`prepareIdentity`) and whenever a sign-in creates a session (`issueSignIn`).

The Steam sign-in adds `STEAM_PASSWORD_REJECTED` and `STEAM_LOGIN_FAILED`. They travel in the `steam.auth.failed` event, not in an HTTP response ([Steam](steam.md#4-steam-guard-challenge)).

The SteamCMD features add `STEAMCMD_INSTALL_FAILED`, `STEAM_WORKSHOP_PATH_NOT_CONFIGURED`, `SERVER_STEAMCMD_TASK_RUNNING` and use `TASK_CONCURRENCY_CONFLICT` for a second SteamCMD task ([Steam](steam.md#error-codes-of-this-feature)). A failed background task carries its code in `errorCode` of the task, not in an HTTP response.

A new error gets a new code in the contract, a message in the web locale file, and a test.

## 5. Authentication

Details of the token model are in the [overview](overview.md#authentication-and-sessions). In the daemon:

- `authenticate` verifies the `Authorization` header only. It rejects a token that is not an access token (`AUTH_TOKEN_TYPE_INVALID`), a token without `sid`, and a token whose session is missing or expired (all `AUTH_SESSION_INVALID`).
- `authenticateIgnoringSession` is used by `POST /auth/logout`. It verifies the token and the role gate but does not require a live session row, so logout succeeds when the session is already gone.
- **Refresh rotation.** Every refresh issues a new refresh token with a new `jti` and stores it on the session row. The previous token stays valid for 60 seconds and is answered with the current token, with no state change. Outside that window, or for any unknown `jti`, the session is deleted and the answer is `401 AUTH_SESSION_EXPIRED`. A refresh token without `jti` is rejected. A client that keeps the previous token inside the 60 second window receives the current one, so the window is a deliberate limit.
- `isSessionActive` writes `last_active_at` at most once every 60 seconds, to avoid write contention in SQLite.
- `POST /realtime/ticket` issues a ticket that is valid for 30 seconds and can be used once (`SseTicketStore`). `authenticateSse` consumes it from `?ticket=` and sets `request.user`.

## 6. Realtime

Two kinds of streams, both SSE:

- **Broadcast stream** (`GET /realtime/sse`). `SseHub` sends every event to every connected client and a `: ping` comment every 15 seconds. Each stream is tied to the user and the session that opened it. The hub closes the streams of a session when it ends: sign-out, revoking that session, revoke-others (all except the caller), a password change (all except the caller) and refresh-token reuse. `revokeSessions` (`services/identity/sessions.ts`) deletes the rows first and then closes the streams. Every 15 seconds the hub also checks each stream's session and closes the streams of a missing or expired session; the check does not update `last_active_at`. If the check throws, the hub fails closed: it closes that session's streams and logs the error (session id, no token); other sessions are still checked. Events today:

| Event                          | Sent when                                                                     |
| :----------------------------- | :---------------------------------------------------------------------------- |
| `server.status.changed`        | A server changes state                                                        |
| `server.stop.failed`           | A delayed stop came due but could not run                                     |
| `server.restart.failed`        | A restart failed in its stop or its start phase                               |
| `server.telemetry`             | A new process and host sample of a server                                     |
| `log.rotated`                  | The followed log file was replaced by a newer one (sent on the log stream)    |
| `server.log.alert`             | The log monitor raised an alert (fault, or error storm), message redacted     |
| `server.telemetry`             | A new CPU and memory sample of a running server                               |
| `steam.auth.status`            | The SteamCMD session status changes                                           |
| `steam.auth.challenge`         | Steam asks for a Guard code                                                   |
| `steam.auth.challenge.expired` | A challenge was not answered in time                                          |
| `steam.auth.failed`            | A SteamCMD sign-in failed, with `{ code, reason? }`                           |
| `task.progress`                | A background task starts, changes phase or progress, or ends, with `{ task }` |

- **Per-client stream** (`openEventStream`). The route owns the response (`reply.hijack()`), sets `Content-Type: text/event-stream` and `X-Accel-Buffering: no`, and sends a heartbeat every 15 seconds. The log stream uses it to send `log.lines` events. It is also tied to the session: the route registers it with the hub (`SseHub.track`), so every session end and a failing check close it like a broadcast stream, and the log follower stops with it. The hub does not write to it; the stream keeps its own heartbeat. A reverse proxy in front must not buffer these responses.

## 7. Services

Services hold the logic; routes parse input, call a service and shape the response. All of them live in `apps/server/src/services/`.

| Service                                                                         | Responsibility                                                                                                                                                           |
| :------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ServerService`, `ModService`, `RestartScheduleService`, `SteamSettingsService` | Business rules of the server, mod, restart schedule and Steam settings routes. They throw `ServiceError`; routes send it with `sendServiceFailure`                       |
| `RestartSchedulerService`                                                       | Polls enabled daily restart schedules in the host time zone, delegates to `ServerLifecycleService.restart` at the warning lead window, and skips stopped or busy servers |
| `ServerLifecycleService`                                                        | State machine, spawn, graceful stop through RCON, force-kill watchdog, restart, reconcile after boot                                                                     |
| `ServerDzConfigService`                                                         | Reads, validates and writes `serverDZ.cfg`, with a version token to detect outside edits                                                                                 |
| `ConfigEditLockService`                                                         | Edit lease per server and file, with a 120 s expiry and a heartbeat                                                                                                      |
| `config-atomic-writer`                                                          | Temporary file, backup, atomic rename                                                                                                                                    |
| `BattlEyeConfigService`                                                         | Generates the BattlEye RCON config from the stored password                                                                                                              |
| `launch-command.service`                                                        | Builds the launch command preview from stored options and mods (uses `@aegis/dayz-config`)                                                                               |
| `ServerQueryService`, `a2s-info.client`                                         | Asks a running server for its A2S_INFO over UDP on `127.0.0.1`; caches answers and failures and shares in-flight queries                                                 |
| `PlayerListService`                                                             | One held RCON session per running server for the player list; released after 5 idle minutes                                                                              |
| `PlayerTracker`                                                                 | Every 15 s reads the logs; every 60 s polls running servers; applies the 90-day retention daily                                                                          |
| `RptIdentityReader`, `player-identity`                                          | Steam64 from the RPT logs, and the GUID and UID derived from it ([player identity](player-identity.md))                                                                  |
| `PlayerRosterService`                                                           | Stores seen players per server                                                                                                                                           |
| `PlayerModerationService`                                                       | Kick and ban over RCON after checking the slot; adds and lifts bans in `bans.txt`                                                                                        |
| `PlayerWhitelistService`                                                        | Lists, adds and removes `whitelist.txt` entries and reads `enableWhitelist` from `serverDZ.cfg`                                                                          |
| `player-rows`                                                                   | Merges the live list, stored players, `bans.txt` and `whitelist.txt` into one row per player                                                                             |
| `ServerTelemetryService`, `host-probe`                                          | Samples CPU and memory of running servers and of the host every 5 s, keeps 120 samples, pushes `server.telemetry` ([telemetry](telemetry.md))                            |
| `ServerTelemetryService`, `host-probe`                                          | Samples the host, and each running process, every 5 s; pushes `server.telemetry` ([telemetry](telemetry.md))                                                             |
| `ServerFsInspectorService`, `server-path-safety`                                | Validates server paths: no traversal, null bytes or symlink escape, per host platform. The check writes and removes a probe file                                         |
| `server-secrets`                                                                | Encrypts and decrypts the RCON password with the vault                                                                                                                   |
| `SteamRunnerService`                                                            | The SteamCMD session: login, Steam Guard challenge, status                                                                                                               |
| `SteamPathService`                                                              | Validates SteamCMD and Workshop paths                                                                                                                                    |
| `SteamWorkshopService`                                                          | Steam Web API calls (10 s timeout, 50 items per batch, up to 200 items per collection)                                                                                   |
| `server-log`                                                                    | Lists the log files of a kind, reads the tail, follows the newest file and rolls over to a new one                                                                       |
| `server-log-search`, `server-log-summary`, `server-adm-events`                  | File-backed reverse-chunk search, error grouping with fault signatures, and the ADM event parser (all bounded by bytes and time)                                         |
| `server-log-incident`                                                           | The one scrubber for the incident export and for alert messages                                                                                                          |
| `ServerLogMonitor`                                                              | Every 2 s reads new log bytes of running servers, raises alerts (60 s cooldown, error storm), keeps the last 50 per server and broadcasts them                           |
| `SseHub`, `SseTicketStore`, `event-stream`                                      | Realtime, see section 6                                                                                                                                                  |

Config files are limited to 64 KiB (`SERVER_CONFIG_MAX_BYTES`). The config routes accept a body of that size plus 32 KiB of envelope.

### Daily restart times

`RestartSchedulerService` follows these rules. Each server is evaluated on its own, so a slow server delays no other.

- A run belongs to its own time. It is skipped and logged when it is more than 30 s late (late poll, sleeping computer), when Aegis started at or after that time, or when the time was created, enabled or edited at or after it. The next time runs as normal.
- The `say` countdown starts when a running, free server enters its warning window, and lasts for the time that is left.
- A stopped server, or one with a pending stop or restart, is checked again until the time. Then the run is skipped and logged.
- A failed first warning is reported once and retried on every poll. The restart is still attempted at the time.
- A stop, restart or crash that ends a countdown before the time does not use up the run. A new countdown starts if the server is free again before the time.
- A countdown that the operator cancels stays cancelled, also after Aegis restarts. Disabling and enabling the time again before it brings the run back.
- Editing, disabling or deleting a time cancels its own countdown and tells the players. It never cancels a manual stop or restart.
- A scheduled countdown that is more than 30 s overdue is dropped, with no further message to players.
- `nextRunAt` in the list response is the earliest enabled run that is not cancelled or skipped.
- A time that daylight saving skips runs once, one hour later on the clock. A repeated time runs once, the first time.

### Log retention

`ServerLogCleanupService` applies a per-server policy to the DayZ logs in the flat profiles root. `ServerLogCleanupScheduler` runs it after a server stops (never blocking a restart) and in a daily sweep.

- Old logs are zipped by day into the Aegis data directory. A source file is deleted only after its archive is flushed to disk and renamed into place. Logs older than the archive retention are deleted without archiving.
- While the server, or another server that shares its profiles directory, is not confirmed stopped, the newest log of each kind and recently written files are kept.
- Cleanup and restore share one lock per server. Restore streams each file, never overwrites one, and does not protect restored files from later cleanups.
- A run that fails or has errors is stored in the last run summary, which the maintenance card shows.

## 8. Logging

Fastify's logger (pino) writes to standard output at `LOG_LEVEL`. The request serializer redacts the query values `ticket`, `token`, `access_token`, `refresh_token` and `sessionToken`, so a credential in a URL never reaches the log. Parameter names are matched after percent-decoding and without regard to case, so `?%74icket=` is redacted too. A name that does not decode to one of these names is left unchanged. Credentials are never logged elsewhere.

A failed sign-in (event `sign_in_failed`: typed name cut at 100 characters, address, reason) and a rate-limit hit (event `rate_limited`: address, method, route) write one `warn` line each. Passwords, tokens and hashes are never logged.

## 9. Tests

Each route and service has a spec next to it (`*.spec.ts`). Route tests build the app with `buildApp` and an in-memory database, and replace the process manager and the RCON client with fakes from `services/server/__fixtures__`. The player list takes its own RCON factory (`playerRconFactory`). Run `pnpm nx run server:test`. The rules are in [testing](../engineering/testing.md).

## 10. Known gaps

- The profile routes are registered twice, under `/api/v1/profile` and `/api/v1/auth/profile`.
- Only login, refresh, the setup route and change-password are rate limited.
- The defaults `HOST=0.0.0.0` and `CORS_ORIGIN` for the dev servers are not production settings (see the open deployment question in the [overview](overview.md#open)).
