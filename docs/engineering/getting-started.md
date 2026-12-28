# Getting Started

|              |                           |
| :----------- | :------------------------ |
| **Status**   | Implemented               |
| **Verified** | Against commit `49b09cc`  |
| **Audience** | Maintainers and AI agents |

## Prerequisites

- **Node.js:** 26, the latest LTS. `.nvmrc` and `engines` in `package.json` pin it, and CI reads `.nvmrc`.
- **pnpm:** the version in the `packageManager` field of `package.json`. Run `corepack enable` to use it.
- **After a Node upgrade:** the native SQLite module is built for one Node version. If the server or the tests fail with `compiled against a different Node.js version` (`NODE_MODULE_VERSION`), run `pnpm rebuild better-sqlite3`. The daemon checks this at start: it prints one message that names the Node version and this command, and exits with code 1.

## Install and run

```bash
pnpm install
pnpm start          # both, in one terminal
```

Or start them separately, one terminal each:

```bash
pnpm start:server   # Fastify daemon on http://localhost:5000
pnpm start:web      # web console on http://localhost:4200
```

The web dev server proxies `/api` to the daemon.

`pnpm start` serves the core modules only and ignores `AEGIS_MODULES_FILE` from the shell. `pnpm start:full` adds the modules of `modules-external/build-lists/full.json` and stops if that file is missing.

`pnpm start`, `pnpm start:full` and `pnpm build` first remove the generated module files and `dist/` (`pnpm clean:modules` does only that). A running instance that serves from `dist/` breaks. The cleanup removes all of `dist/`, so keep no daemon data there (`DSM_DATA_DIR` is relative to the working folder).

> **Windows:** `pnpm start` and `pnpm start:full` handle the drive letter themselves. They also correct an inherited `NX_WORKSPACE_ROOT_PATH` with a lowercase drive, which some IDE terminals set. `start:web` and `start:server` do not. For `start:web` and `start:server`, start both servers from the path with an uppercase drive letter (`D:\Projects\...`). A lowercase `d:\` path makes Vite load some modules twice, which duplicates `AuthContext` and breaks sign-in.

On first start the daemon creates the database with no account. It then creates a temporary setup account and writes its username and password to `manager-data/setup-credentials.txt`. The log prints the path of the file and the time it expires, never the credentials. The setup account and the file are valid for 60 minutes. Restart the daemon to get new ones. Creating the root account deletes the setup account and the file. No variable presets a password.

The file has mode `0600` where the platform supports it. On Windows the mode bits have no effect, so Aegis restricts the file with `icacls` to the current user and Administrators and removes inherited permissions. If it cannot do this (for example on a non-NTFS volume), the start fails. `manager-data/.vault.key` still inherits the ACL of the data directory: restrict that directory to the account that runs Aegis. The file is replaced with a rename, so the data directory needs no hard link support for it.

## Configuration

Copy `.env.example` to `.env.local`. The daemon validates its environment with Zod at startup (`apps/server/src/config/env.ts`) and refuses to start on invalid values.

| Variable                           | Default                                       | Purpose                                                                                    |
| :--------------------------------- | :-------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `PORT`                             | `5000`                                        | Daemon port                                                                                |
| `HOST`                             | `0.0.0.0`                                     | Bind address. A non-loopback address logs a start warning: put HTTPS in front of Aegis     |
| `NODE_ENV`                         | `development`                                 | `development`, `production` or `test`                                                      |
| `CORS_ORIGIN`                      | `http://localhost:4200,http://127.0.0.1:4200` | Allowed browser origins, comma-separated                                                   |
| `LOG_LEVEL`                        | `info`                                        | Pino level                                                                                 |
| `SESSION_SECRET`                   | none                                          | Optional, at least 32 characters. Empty: Aegis keeps a key in `manager-data/.session.key`  |
| `DSM_DATA_DIR`                     | `manager-data`                                | Folder for the database, its copies, keys, setup file and config backups. Printed at start |
| `DSM_WEB_DIR`                      | none                                          | Folder of the built web app. Empty: `dist/apps/web` in `production`, otherwise not served  |
| `TRUST_PROXY`                      | off                                           | Reverse proxy to trust: an address or CIDR list, or `true`. See "Behind a reverse proxy"   |
| `DSM_SERVER_READY_POLL_MS`         | `2000`                                        | Pause between readiness checks of a starting server                                        |
| `DSM_SERVER_POLL_INTERVAL_MS`      | `5000`                                        | Liveness poll for supervised processes                                                     |
| `DSM_SERVER_STOP_TIMEOUT_MS`       | `60000`                                       | Time to wait for a graceful stop before force-killing                                      |
| `STEAM_VAULT_KEY`, `DSM_VAULT_KEY` | none                                          | Key for encrypted secrets. Without one, a key file is created in `manager-data/.vault.key` |
| `VITE_API_URL`                     | empty                                         | Web app: API origin. Empty uses the Vite proxy                                             |
| `AEGIS_MODULES_FILE`               | none                                          | Build and check commands: extra module list. Set it in the shell only (see "Modules")      |

### Modules

A build contains the modules of the core list, `modules/build-list.json`, plus the modules of the list that `AEGIS_MODULES_FILE` names (absolute, or relative to the repository root). The core list is empty. A list is a JSON array of ids such as `["fixture"]`, or an object `{ "edition": "Lab", "modules": ["fixture"] }`. Without `edition`, the app shows `CE`; with it, that name (1 to 8 Latin letters, digits and single spaces) in the sidebar and tab titles. Each id is a folder in `modules/` or in the git-ignored `modules-external/`. A missing list, an unknown, repeated or ambiguous id, an id that is already in the core list, or a broken module folder stops the command.

Set `AEGIS_MODULES_FILE` in the shell only. Nx commands also read `.env*` files, but `pnpm lint`, `pnpm lint:types` and `pnpm check:cycles` do not, so a value in such a file gives them a different module set.

`pnpm` scripts and Nx targets generate the files that include the listed modules before they run. The editor reports the generated imports as missing until a command has run once. A running dev server does not re-read the list: restart it after a change. Use one list at a time in one checkout.

### Behind a reverse proxy

Set `TRUST_PROXY` to the address or CIDR list of your proxy, for example `127.0.0.1` or `10.0.0.0/8,::1`. Aegis then reads the client address from `X-Forwarded-For` for the sign-in rate limit and the address stored with each session. If it is left off, all clients share the proxy address. `true` trusts every hop, so a client can choose its own address when the proxy appends to `X-Forwarded-For` instead of replacing it. Numbers (hop counts) are not accepted. The accepted keywords, in lower case, are `loopback`, `linklocal` and `uniquelocal`. The proxy must append to or overwrite `X-Forwarded-For`, and clients must not be able to reach Aegis directly, otherwise the address list has no effect. A forwarded value that is not a valid IP address is recorded as `unknown`. An invalid value stops the start and names `TRUST_PROXY`.

#### HTTPS with Caddy

[Caddy](https://caddyserver.com/docs/) is the tested reverse proxy. nginx and Traefik are untested. Caddy gets the certificate, redirects HTTP to HTTPS and passes event streams through without buffering. Start Aegis as in "Production setup", then use one of these two `Caddyfile` configurations with your own host name, and start it with `caddy run` in the folder of the file (or as a service).

A host name on your local network only (tested):

```text
{
	log default {
		format filter {
			request>uri query {
				replace ticket REDACTED
			}
		}
	}
}

aegis.home.arpa {
	tls internal
	reverse_proxy 127.0.0.1:5000
}
```

A public domain (untested). The domain must resolve to the machine, and ports 80 and 443 must be reachable from the internet:

```text
{
	log default {
		format filter {
			request>uri query {
				replace ticket REDACTED
			}
		}
	}
}

aegis.example.com {
	reverse_proxy 127.0.0.1:5000
}
```

**Aegis settings.** With Caddy on the same machine, set both in the shell or the service environment:

```text
HOST=127.0.0.1
TRUST_PROXY=127.0.0.1
```

Keep `127.0.0.1` in the `Caddyfile`, not `localhost`, so that the address Aegis sees matches `TRUST_PROXY`. Allow inbound ports 80 and 443 in the firewall. Add no inbound rule for port 5000, and remove one that exists. Caddy ignores an `X-Forwarded-For` sent by a client, so a client cannot choose its recorded address.

With Caddy on another machine, set `HOST` to the LAN address of the Aegis machine and `TRUST_PROXY` to the address of the proxy, point `reverse_proxy` to the Aegis address, and allow port 5000 in the firewall from the proxy only. Remove every other allow rule that covers port 5000, such as a port rule or the `node.exe` program rule that Windows creates from its listen prompt. Otherwise other hosts bypass the proxy. The hop from Caddy to Aegis is unencrypted HTTP, passwords and tokens included: use this setup only on a trusted network, or keep Caddy on the same machine.

**LAN certificate.** `tls internal` signs the certificate with Caddy's own certificate authority (CA). Each client must resolve the host name to the Caddy machine (local DNS or the `hosts` file) and trust the CA:

- On the Caddy machine: Caddy tries to add its root certificate to the system trust store when it first uses it. If it has no permission, run `caddy trust` as administrator or with `sudo` while Caddy runs.
- On every other device: copy `pki/authorities/local/root.crt` from Caddy's data folder and import it as a trusted root authority. The data folder is `%AppData%\Caddy` on Windows and `$HOME/.local/share/caddy` on Linux, for the account that runs Caddy (the Linux package service uses `/var/lib/caddy/.local/share/caddy`). Some browsers keep their own trust store and need the import there too. Never copy the `.key` files.

**HSTS (optional).** Aegis does not send `Strict-Transport-Security`. To add it in the proxy, put this line in the site block:

```text
header Strict-Transport-Security "max-age=31536000"
```

A browser that has seen it refuses plain HTTP for that host name on every port, `http://host:5000` included, and allows no bypass of a certificate error until the time (one year here) runs out.

**Logs.** The event stream addresses carry one-time `?ticket=` values. Keep the global options block at the top of the `Caddyfile`: without it, Caddy writes the values into its own log, for example when a client disconnects or Aegis is down. If your `Caddyfile` already has a global block, put the `log default` part into it. Also leave access logs off (the default: no `log` directive in a site block).

The web app and the API must share one origin, as they do here. The `Content-Security-Policy` of Aegis blocks a custom build whose `VITE_API_URL` points to another origin.

Without a proxy, nothing changes: Aegis keeps serving plain HTTP.

### Production setup

One process serves the web app and `/api/v1` on one port.

1. Run `pnpm build`.
2. Set `NODE_ENV=production`. The default is `development`, which serves no web app.
3. Run `node dist/apps/server/main.js` and open `http://localhost:5000`.

The built server reads no env file: only the Nx commands read `.env*`, so `.env.local` has no effect here. Set `NODE_ENV` and every other variable in the shell or in the service environment.

Aegis finds the web build next to the server build, so the working directory does not matter for it. `DSM_DATA_DIR` still resolves against the working directory. Set `DSM_WEB_DIR` only if the web build is somewhere else. A production start without a web build fails and names the folder. Restart Aegis after a new build: it serves the files it found at start.

Put HTTPS in front of Aegis with a reverse proxy that you provide. Aegis does not manage certificates. See [HTTPS with Caddy](#https-with-caddy). Leave `SESSION_SECRET` empty to let Aegis generate a key once and keep it in `manager-data/.session.key`. It signs the login tokens. Set it only if the data directory is not kept between starts (every start would then create a new key and sign everyone out), or if the key must come from your own secret store. If the key file is invalid, the start fails and names the file: fix it, delete it (this signs everyone out), or set `SESSION_SECRET`. The data directory must support hard links (NTFS, ext4 and xfs do; FAT, exFAT and some network shares do not). On such a directory, set `SESSION_SECRET` instead.

## Upgrade and roll back

These steps are for a source install. `manager-data/` below is the folder `DSM_DATA_DIR`.

**Upgrade**

1. Stop Aegis.
2. Check out the new release (for example `git fetch --tags`, then `git checkout v<version>`).
3. Run `pnpm install`. For a production setup, also run `pnpm build`.
4. Start Aegis.

If the new release changes the database, the start first copies it to `manager-data/backups/database/before-<id>.sqlite` and prints the path. Aegis keeps the last 5 copies. The copies do not include the key files `manager-data/.vault.key` and `manager-data/.session.key`: keep those in place, and include them in your own backups. A copy holds password hashes and encrypted secrets, so protect it like the database.

If the copy or a database change fails, the start stops, the message says why, and the database is unchanged. Start the previous release again; there is nothing to restore.

**Roll back after a successful upgrade**

If no start of the new release printed "Database copied before the upgrade", the database did not change: keep it, skip steps 2 and 3, and only go back to the previous release. Do not restore an older copy.

Otherwise, a rollback loses everything written after the upgrade. It also brings back what was there before it: accounts deleted or disabled since then, old passwords and old sessions. Check the accounts afterwards.

1. Stop Aegis.
2. In `manager-data/database/`, delete `manager.sqlite`, `manager.sqlite-wal` and `manager.sqlite-shm` (the last two may not exist).
3. Copy (do not move) the `before-*.sqlite` file from `manager-data/backups/database/` to `manager-data/database/manager.sqlite`. Restore only the copy that this upgrade printed, or the one that an error message names.
4. Check out the previous release, run `pnpm install` and, for a production setup, `pnpm build`.
5. Start Aegis.

A release after 0.3.0 refuses a database that a newer release upgraded, and names the copy to restore. Releases 0.3.0 and older do not check this: they open a newer database without a warning, so if the upgrade printed a copy path, always restore that copy before you start one of them.

**Upgrading from a release before 0.2.0.** The session secret handling changed, so every session ends and operators sign in again. An `admin` account that still has the default password `admin` is locked at start and removed when the root account is created. Other accounts are not changed.

## Commands

Prefer `pnpm nx` for tasks, so Nx caching and the project graph apply.

| Command                            | Purpose                                                           |
| :--------------------------------- | :---------------------------------------------------------------- |
| `pnpm test`                        | Vitest for every project                                          |
| `pnpm test:coverage`               | Vitest with coverage                                              |
| `pnpm nx run <project>:test`       | Tests for one project (`web`, `server`, `ui`, `database`, ...)    |
| `pnpm typecheck`                   | TypeScript across the workspace                                   |
| `pnpm lint`, `pnpm lint:fix`       | ESLint with zero warnings allowed                                 |
| `pnpm lint:types`                  | Deprecated calls and unawaited promises. Takes about a minute     |
| `pnpm format:check`, `pnpm format` | Prettier                                                          |
| `pnpm check:cycles`                | Circular dependency check (Madge)                                 |
| `pnpm build`                       | Production build of the apps                                      |
| `pnpm storybook`                   | Storybook for `@aegis/ui` on `http://localhost:6006`              |
| `pnpm docs:sync`                   | Regenerate `history.md` and copy FAQ and history into the web app |
| `pnpm graph`                       | Nx project graph                                                  |

For repository layout and dependency rules, see the [architecture overview](../architecture/overview.md).
