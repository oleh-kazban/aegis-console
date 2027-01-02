# Aegis: DayZ Server Manager

[![CI](https://img.shields.io/github/actions/workflow/status/oleh-kazban/aegis-console/ci.yaml?branch=master&label=CI&logo=github)](https://github.com/oleh-kazban/aegis-console/actions/workflows/ci.yaml)
[![PR Validation](https://img.shields.io/github/actions/workflow/status/oleh-kazban/aegis-console/pr-validation.yaml?label=PR%20Validation&logo=github)](https://github.com/oleh-kazban/aegis-console/actions/workflows/pr-validation.yaml)
[![License: Non-Commercial](https://img.shields.io/badge/License-Non--Commercial-blue.svg)](./LICENSE)

Running a DayZ server usually means juggling batch scripts, editing large config files by hand, and hoping a missing bracket does not break the server. When a server crashes at 2 AM or a mod update quietly breaks compatibility, you dig through raw log files to find out why.

**Aegis** is a self-hosted web console for administering DayZ Dedicated Servers, on Windows x64 and Linux x64. It runs on the same machine as the game server, supervises the process, edits its configuration safely, and manages Steam Workshop mods. It is built on four pillars: security, consistency, comfort for the people who run servers, and a modern interface.

> **This repository is Aegis CE**, the community edition: the core console and the module mechanism, with no feature module. The running app shows the name.

> **Status: early development.** Aegis is not ready for production use. Most of the console is built. Some features are planned. This README says which is which.

## Table of Contents

- [What works today](#what-works-today)
- [Themes](#themes)
- [Responsive layout](#responsive-layout)
- [What is not built yet](#what-is-not-built-yet)
- [Modules](#modules)
- [Aegis Pro](#aegis-pro)
- [Documentation](#documentation)
- [How it works](#how-it-works)
- [Run Aegis](#run-aegis)
- [Configuration](#configuration)
- [Windows service](#windows-service)
- [Linux service](#linux-service)
- [Upgrade and roll back](#upgrade-and-roll-back)
- [Reset a password](#reset-a-password)
- [Technical Stack](#technical-stack)
- [Getting started (development)](#getting-started-development)
- [Workspace Commands](#workspace-commands)
- [Project structure](#project-structure)
- [License](#license)

## What works today

The screenshots come from the running console with demo data, in the default light theme, Namalsk Day.

### Sign-in and sessions

Password sign-in with short-lived tokens, a profile page and password change.

![The sign-in page](screenshots/sign-in.jpg)

Your profile lists your active sessions, and you can revoke any of them.

![The profile page with password change and the list of active sessions](screenshots/sessions.jpg)

### Servers

Register a server, set its ports and BattlEye RCON, check its paths on disk, and pick the active server.

![The Server Settings page with general information, network settings and file paths](screenshots/server-settings.jpg)

### Server lifecycle and safe shutdown

Start, stop, restart and force-stop the server from the browser, with live status. A stop asks the game to shut down through BattlEye RCON (`#shutdown`) so it can save its world, and only kills the process if it does not exit in time. You can also schedule a delayed stop or restart. If Aegis restarts, a running game server keeps running and Aegis finds it again.

![The Maintenance page with a running server and its lifecycle controls](screenshots/server-lifecycle.jpg)

You can also set daily restart times, with countdown warnings sent to players over RCON.

For unattended running, the Maintenance page has two switches per server, both off by default:

- **Restart after a crash.** Aegis starts the server again about 10 seconds after a crash. After 3 automatic restarts within 10 minutes it gives up, and the server's status says so until the next start. A server that was stopped, or that shut down cleanly outside Aegis (shown as "Stopped outside Aegis"), is not restarted. A process ended from outside, for example in Task Manager, counts as a crash.
- **Start when Aegis starts.** Aegis starts the server every time Aegis itself starts, even if an operator had stopped it.

Aegis does not start a server by itself while its query port already answers, or while a backup, restore, wipe, SteamCMD task or configuration edit holds it. The server's status says why.

### Players

One table of connected and previously seen players, with search and filters. Send a message to all players, kick, ban and manage the whitelist from the browser.

### Server logs

Read the RPT, ADM, script and crash logs in the browser. Search a whole file, with regular expressions if you need them, filter by warnings and errors, see repeated issues grouped, view admin log lines as structured events, and download a file or an incident report.

![The Server logs page showing an ADM log with connects, chat, hits and a kill](screenshots/server-logs.jpg)

### Log rotation and archiving

Old logs in `profiles/` and the server install folder are packed into daily `.zip` archives and excess crash dumps are removed, on demand or automatically after a server stop and once a day. A dry run shows what will happen before anything is deleted. Archives can be downloaded, restored into the folders they came from or deleted. Automatic cleanup is off until you enable it.

![The log rotation card with storage totals, the retention policy, a dry-run preview and the list of archives](screenshots/log-rotation.jpg)

### `serverDZ.cfg` editor

Syntax and value checks while you type, a lock so two operators do not edit at once, atomic saves with a backup, and a history of revisions you can restore.

![The serverDZ.cfg editor with a live check error on maxPlayers](screenshots/serverdz-editor.jpg)

### Launch command

A preview of the exact command that starts your server, built from your options and mod list. There is no free-text argument field, so a typo cannot add an unsafe argument.

![The engine launch parameters and the compiled launch command](screenshots/launch-command.jpg)

### Mods

Add Workshop and local mods, set their load order, search and look up Workshop items and collections, check for updates, and import or export a launcher preset.

![The Mods page with the mod list, load order, sync status and launch flags](screenshots/mods.jpg)

### Steam

Store SteamCMD settings and credentials (encrypted), sign in with Steam Guard, and run a diagnostics check.

![The SteamCMD diagnostics dialog with the check results](screenshots/steam-diagnostics.jpg)

### In-app help

An operator cheatsheet and the release history, available on every page.

![The help window with the operator cheatsheet](screenshots/help.jpg)

### Languages

English and Ukrainian. Each operator picks a language in their profile; until then the console follows the browser language.

![The Maintenance page in Ukrainian](screenshots/ukrainian.jpg)

## Themes

Aegis supports multiple themes, and each operator picks one in their profile. The defaults are Namalsk Day (light) and Namalsk Night (dark). Here is the same page in both:

<table>
  <tr>
    <th width="50%">Namalsk Day</th>
    <th width="50%">Namalsk Night</th>
  </tr>
  <tr>
    <td><img src="screenshots/mods.jpg" alt="The Mods page in the light Namalsk Day theme"></td>
    <td><img src="screenshots/mods-dark.jpg" alt="The Mods page in the dark Namalsk Night theme"></td>
  </tr>
</table>

There are 12 official themes, six light and six dark:

| Light                 | Dark                    |
| :-------------------- | :---------------------- |
| Namalsk Day (default) | Namalsk Night (default) |
| Frostline Day         | Sakhal Night            |
| Chernarus Overcast    | Tisy Bunker             |
| Livonia Clearing      | Nadbor Pine             |
| Badlands Sun          | Badlands Dusk           |
| Krasno Dawn           | Signal Flare            |

## Responsive layout

The console adapts to the width of the window. Here is the Mods page at four sizes.

### Wide (1920 px)

![The Mods page on a wide screen, with the sidebar and all columns visible](screenshots/size-wide.jpg)

### Narrow (1024 px)

![The Mods page in a narrow window, with the sidebar and wrapped toolbar buttons](screenshots/size-narrow.jpg)

### Tablet (768 px) and mobile (390 px)

Below 1024 px the sidebar moves into a menu.

<table>
  <tr>
    <th>Tablet</th>
    <th>Mobile</th>
  </tr>
  <tr>
    <td valign="top"><img src="screenshots/size-tablet.jpg" alt="The Mods page at tablet width" width="520"></td>
    <td valign="top"><img src="screenshots/size-mobile.jpg" alt="The Mods page at phone width" width="264"></td>
  </tr>
</table>

## What is not built yet

These are planned.

- Installers and in-app updates. You can [download or build a self-contained package](#run-aegis) for Windows or Linux. The packages can run as a [Windows service](#windows-service) or a [Linux service](#linux-service)
- More languages (Polish, German, Italian and French)

Finished work is listed in the [release history](history.md).

## Modules

A module adds menu items, pages and API routes at build time. An administrator can switch an installed module on or off for each server. Modules are compiled into the build. A build from source contains the modules listed in `modules/build-list.json` and in the list that `AEGIS_MODULES_FILE` names. A list is a JSON array of module ids, or `{ "edition": "Lab", "modules": [...] }`. Each id is a folder in `modules/` or in the git-ignored `modules-external/`. `modules/fixture/` is an example.

## Aegis Pro

Aegis Pro is Aegis CE plus the modules below. Their code is not part of this repository.

| Module       | What it adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| World map    | **Tactical map:** player positions, combat and death events, and mission overlays such as world events and spawn points, on the terrain of your server's map. Positions come from the admin log, or live from the optional [Aegis Telemetry Mod](#companion-tools), which also reports vehicles.<br>**Loot heatmap:** where the central economy can spawn loot, filtered by item, category and usage, with items that never spawn and gas zones.<br>**Map packs:** import maps made with [Aegis Map Packer](#companion-tools). Maps are not bundled. |
| Expansion AI | Tactical map layers for DayZ Expansion AI: patrols, dynamic gas zone AI and roaming areas. It needs the Expansion AI addon on the server.                                                                                                                                                                                                                                                                                                                                                                                                            |

### Tactical map

See where your players are and where they fought, on the terrain of your own server, with the mission's world events and player spawn points as overlays you can switch. Search for a player, measure a distance, or copy the coordinates under the cursor.

![The tactical map of Chernarus with named player positions, a 1 km grid and the player list](screenshots/tactical-map.jpg)

### Loot heatmap

Check your loot economy before your players do. Search for an item to see the buildings where it can spawn, narrow the map by category and usage, list the items that never spawn, and lay the gas zones on top.

![The loot heatmap of Chernarus showing the spawn places of the AKM, with the item finder and filters](screenshots/loot-heatmap.jpg)

### Companion tools

Optional standalone repositories that extend Aegis Console without bundling copyrighted game assets or requiring players to download extra mods:

- **[Aegis Map Packer](https://github.com/oleh-kazban/aegis-map-packer)** — Standalone CLI tool (and single-file `.exe` builder) that generates DayZ Map Pack (`.zip`) archives with WebP tile pyramids and landmarks directly from your local DayZ + DayZ Tools installation (official or modded PBOs) or custom square map images.
- **[Aegis Telemetry Mod (`@AegisTelemetry`)](https://github.com/oleh-kazban/aegis-telemetry-mod)** — Lightweight, 100% server-side DayZ mod (`-serverMod=@AegisTelemetry`) that exports live player positions, headings, vitals, optional Terje Medicine/Radiation stats, and active vehicle locations for live maps — players never need to subscribe to or download it.

---

## Documentation

- **[Operator cheatsheet and FAQ](faq.md):** default ports, why a graceful shutdown matters, how mod signature keys work, and what to back up. Also [in Ukrainian](faq.uk-UA.md).
- **[Release history](history.md):** completed work, generated from the backlog.
- **In-app help:** press <kbd>Shift + ?</kbd> anywhere in the console, or use the help icon in the header.

---

## How it works

Aegis is a standalone, self-hosted application that runs on the same machine (or local network) as your DayZ server:

```text
[ DayZ Dedicated Server ]
         ^
         | Process control, RCON (#shutdown), game file access
         v
[ Aegis backend (Fastify) ] <---> [ SQLite database ]
         ^
         | REST API (/api/v1) + Server-Sent Events
         v
[ Aegis web console (React 19) ]  (browser on a PC, tablet or phone)
```

- **No cloud.** Aegis runs on your own hardware. It talks to Steam only to sign in and to look up Workshop items.
- **Your game files stay as they are.** Aegis does not change DayZ's file layout. Your configs and storage remain standard DayZ files.

---

## Technical Stack

[![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![NodeJS](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Fastify](https://img.shields.io/badge/Fastify-000000?style=for-the-badge&logo=fastify&logoColor=white)](https://fastify.dev/)
[![TailwindCSS](https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Vite](https://img.shields.io/badge/Vite_8-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-07405E?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Nx](https://img.shields.io/badge/Nx-143055?style=for-the-badge&logo=nx&logoColor=white)](https://nx.dev/)
[![pnpm](https://img.shields.io/badge/pnpm-4A4A4A?style=for-the-badge&logo=pnpm&logoColor=F69220)](https://pnpm.io/)

- **Frontend:** React 19, Vite, TanStack Router (typed routes and search parameters), TanStack Query v5, Tailwind CSS v4, and i18next for translations.
- **Backend:** Node.js, a Fastify REST API, server-sent events for live status, and SQLite through Drizzle ORM.
- **Monorepo:** an Nx workspace with `pnpm` and enforced module boundaries (`@nx/enforce-module-boundaries`).

---

## Run Aegis

Aegis runs from a package: one folder that needs no Node.js, pnpm or source checkout. Packages exist for Windows x64 and x86_64 Linux with glibc (Ubuntu 22.04 or later). Other distributions, Alpine and a clean Windows without the Visual C++ runtime are not verified.

1. **Get a package.** [Download and verify](#download-and-verify) it from a release that lists the package files. Otherwise, on a source checkout with the [prerequisites](#prerequisites), stop `pnpm start` and run `pnpm build:package` on the operating system you want the package for. It prints the folder under `release/`.
2. **Install.** Extract the archive (`tar -xzf aegis-X.Y.Z-linux-x64.tar.gz` on Linux, **Extract All** or `Expand-Archive` on Windows) and move the `aegis-X.Y.Z-<platform>-x64` folder to where Aegis should live. Copy a package that you built out of `release/`. On Linux keep the file modes (`cp -a`). Restrict the folder to the account that runs Aegis: it holds `manager-data/` with keys and the database.
3. **Start** from a terminal in the package folder: `./bin/aegis.sh` on Linux, `.\bin\aegis.cmd` on Windows.
4. **Sign in** at `http://localhost:5000`. The first start writes the username and password of a temporary setup account to `manager-data/setup-credentials.txt`. They last 60 minutes; restart Aegis for new ones. You then create the root account.

**Stop** with Ctrl+C, or with `SIGTERM` on Linux. A DayZ server that Aegis started keeps running.

Aegis listens on `0.0.0.0` by default: put [HTTPS](#https) in front of it.

To run a source checkout in production instead, run `pnpm build`, set `NODE_ENV=production` and run `node dist/apps/server/main.js`. The built server reads no `.env` file.

### Download and verify

A release with packages lists four files:

- `aegis-X.Y.Z-windows-x64.zip` and `aegis-X.Y.Z-linux-x64.tar.gz`: the packages.
- `SHA256SUMS`: the checksum of each package.
- `SHA256SUMS.sig`: the Ed25519 signature of `SHA256SUMS`.

Download your package, `SHA256SUMS` and `SHA256SUMS.sig` into one folder. Take the public key [`release-key.pub`](scripts/release-key.pub) from this repository, not from the downloaded archive, and put it in the same folder.

**1. Signature.** With OpenSSL 3 on Linux:

```bash
openssl pkeyutl -verify -pubin -inkey release-key.pub -rawin -in SHA256SUMS -sigfile SHA256SUMS.sig
```

With Node.js, on Windows or Linux:

```text
node -e "const c=require('crypto'),f=require('fs');const ok=c.verify(null,f.readFileSync('SHA256SUMS'),f.readFileSync('release-key.pub'),f.readFileSync('SHA256SUMS.sig'));console.log(ok?'Signature OK':'BAD SIGNATURE');process.exitCode=ok?0:1"
```

On Windows without Node.js or OpenSSL, only the checksum check is practical.

**2. Checksum.** On Linux:

```bash
sha256sum -c --ignore-missing SHA256SUMS
```

In PowerShell on Windows, `True` means that the file matches:

```powershell
$file = 'aegis-X.Y.Z-windows-x64.zip'
(Get-FileHash ".\$file").Hash -eq (-split (Select-String -Path SHA256SUMS -SimpleMatch $file).Line)[0]
```

Do not use a file that fails a check. The signature shows that the files come from the release pipeline of this project. It does not show that they are free of defects.

The Windows files are not code-signed, so Windows SmartScreen can warn on the first run. Verify the download first, then choose **More info** and **Run anyway**.

---

## Configuration

A package reads `aegis.conf` and the environment. A source checkout reads the environment (the development commands also read `.env.local`). Aegis refuses to start on an invalid value.

| Variable                           | Default                                       | Purpose                                                                                |
| :--------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------------------------- |
| `PORT`                             | `5000`                                        | Backend port                                                                           |
| `HOST`                             | `0.0.0.0`                                     | Bind address                                                                           |
| `NODE_ENV`                         | `development`                                 | `development`, `production` or `test`. A package is always `production`                |
| `CORS_ORIGIN`                      | `http://localhost:4200,http://127.0.0.1:4200` | Allowed browser origins, comma-separated                                               |
| `LOG_LEVEL`                        | `info`                                        | Log level                                                                              |
| `SESSION_SECRET`                   | none                                          | At least 32 characters. Empty: Aegis keeps a key in `manager-data/.session.key`        |
| `DSM_DATA_DIR`                     | `manager-data`                                | Data folder: database, keys, setup file and backups                                    |
| `DSM_WEB_DIR`                      | none                                          | Folder of the built web app, if it is not next to the server build                     |
| `TRUST_PROXY`                      | off                                           | Reverse proxy to trust: an address or CIDR list, or `true` (trusts every hop)          |
| `DSM_SERVER_READY_POLL_MS`         | `2000`                                        | Pause between readiness checks of a starting server                                    |
| `DSM_SERVER_POLL_INTERVAL_MS`      | `5000`                                        | Liveness poll of supervised processes                                                  |
| `DSM_SERVER_STOP_TIMEOUT_MS`       | `60000`                                       | Time to wait for a graceful stop before force-killing                                  |
| `STEAM_VAULT_KEY`, `DSM_VAULT_KEY` | none                                          | Key for encrypted secrets. Without one, Aegis keeps a key in `manager-data/.vault.key` |
| `VITE_API_URL`                     | empty                                         | Development only: API origin of the web app                                            |
| `AEGIS_MODULES_FILE`               | none                                          | Build and check commands only: extra [module](#modules) list. Set it in the shell      |

### Settings file

`aegis.conf` in the package folder holds settings for every start: the service, a console start and the `aegis` commands. The package ships without it, so create it.

```text
# One KEY=value per line.
PORT=8080
DSM_DATA_DIR=D:\Aegis data
```

- It takes the variables of the table above, except `NODE_ENV`, `VITE_API_URL` and `AEGIS_MODULES_FILE`. Any other key stops the start.
- A value is taken as written: no quotes, no trailing comment, no `%VAR%`.
- A non-empty environment variable overrides the file, also a machine-wide one for the service.
- A relative folder in the file resolves against the package folder.
- The file may hold vault keys. Protect it like the database.

### HTTPS

Aegis serves plain HTTP and does not manage certificates. Put a reverse proxy in front of it. [Caddy](https://caddyserver.com/docs/) is the tested one; nginx and Traefik are untested. With Caddy on the same machine, set `HOST=127.0.0.1` and `TRUST_PROXY=127.0.0.1` and use this `Caddyfile` with your host name:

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

- Keep the global `log` block: without it, Caddy can write one-time sign-in tickets of the event streams into its log. Leave access logs off.
- `tls internal` is for a LAN name. Each device must resolve the name and trust Caddy's root certificate (`pki/authorities/local/root.crt` in Caddy's data folder). Never copy the `.key` files. For a public domain (untested), remove the line and open ports 80 and 443 to the internet.
- Allow ports 80 and 443 in the firewall, and no inbound rule for port 5000.
- A proxy on another machine sends passwords and tokens to Aegis as plain HTTP. Use that only on a trusted network, allow port 5000 from the proxy only, remove every other allow rule that covers port 5000 (such as the `node.exe` program rule that Windows creates from its listen prompt), and set `HOST` and `TRUST_PROXY` to match.

---

## Windows service

The Windows package can run as a service that starts with Windows, with nobody signed in. The service is named `Aegis` and runs as **LocalSystem**.

### Before you install

- **DayZ, its mods and SteamCMD then run with full rights on the machine.** A normal user who can write to their folders can gain those rights, and so can an Aegis admin, who chooses the server paths. Protect those folders, and give Aegis accounts only to people you trust with the machine.
- Unpack a fresh package into a folder whose parent folders only administrators can change. The same applies to the parents of a `DSM_DATA_DIR` outside the package: whoever can rename one can run programs as SYSTEM.
- Give the data folder to Aegis alone: install rewrites the rights of everything in it. It must not contain the package folder.
- Install does not protect a `DSM_WEB_DIR` outside the package.
- The package and data folders must hold no links or junctions.
- Put every setting that your shell holds, such as `STEAM_VAULT_KEY`, into `aegis.conf`. Without the same vault key, stored secrets cannot be read.

### Install and remove

In an administrator shell in the package folder:

```bat
.\bin\aegis.cmd service install
.\bin\aegis.cmd service uninstall
```

Install makes Administrators the owner of the package and data folders and leaves access to Administrators and SYSTEM only. Normal users lose read access too. It can take minutes. If the port is in use or Aegis does not answer within 60 seconds, the service stays registered but stopped: fix the cause named in the logs and run `Start-Service Aegis`.

Uninstall stops Aegis and removes the service. Data, settings, logs and folder rights stay. If the package folder is gone, run `sc.exe delete Aegis`.

### Run it

Use `Start-Service`, `Stop-Service`, `Restart-Service` and `Get-Service Aegis` in an administrator PowerShell. Stopping or uninstalling the service leaves DayZ servers running. After a crash of Aegis, Windows starts it again in 10 seconds. After a computer restart, Aegis starts only the DayZ servers that have "Start when Aegis starts" switched on, or have auto-restart on and were running when the computer went down without shutting down cleanly.

- **A stop right after a crash does not stick.** The restart is already scheduled. Check `Get-Service Aegis` a few seconds later and stop it again.
- **Do not run a console Aegis beside the service.** With the port taken, Windows restarts the service without limit until the port is free or you stop the service.
- **Shut down is not a restart.** With Fast Startup, Windows "Shut down" does not end services: the service and DayZ servers resume at power-on. Only "Restart" gives a fresh boot.
- Logs are in `logs\` in the package folder.
- A console start and `reset-password` now need an administrator shell.
- The DayZ console window is not visible, and a server that ends by itself has no exit code.
- A service sees no mapped drives and not your user profile, so set paths by hand. You may have to sign in to Steam again.
- A service shows no firewall prompt. Add inbound rules for the Aegis port and the DayZ ports yourself.

---

## Linux service

The Linux package can run as a systemd service, `aegis.service`, that starts at boot. It runs as an unprivileged account, never as root. Verified target: Ubuntu 22.04.

### Before you install

- Put the package under folders that only root owns and can write, such as `/opt/aegis`: `sudo mv <package folder> /opt/aegis`. A package in a home folder is refused. The same applies to a `DSM_DATA_DIR` outside the package, such as `/opt/aegis-data`. The account must be able to pass through these folders.
- The package and data folders themselves must belong to root, the service account or you, and others must not write them. Run `chmod -R go-w <package folder>` if your copy left group write on.
- Give the data folder to Aegis alone: install changes the owner and permissions of everything in it. It must not be a system folder, contain a home folder or the package, or be in the package's `app` or `bin`.
- The package folder must hold no links. In the data folder, a link must point inside the data folder.
- Put every setting that your shell holds, such as `STEAM_VAULT_KEY`, into `aegis.conf`. With an `aegis.conf`, the account needs a group of its own.
- The account must own the DayZ server and SteamCMD folders outside the data folder. Install does not check or change them.

### Install and remove

In the package folder:

```bash
sudo ./bin/aegis.sh service install                  # runs as the user who calls sudo
sudo ./bin/aegis.sh service install --user <name>    # runs as another existing account
sudo ./bin/aegis.sh service uninstall
```

Run `service install` from a package you trust: until it finishes, your own account may still be able to change the files that `sudo` runs. Install makes root the owner of the package, read-only for the account, and gives the data folder to the account with no access for other users. Upgrades and changes to `aegis.conf` then need `sudo`. If the port is in use or Aegis does not answer within 60 seconds, the service stays installed and enabled but stopped: fix the cause and run `sudo systemctl start aegis`.

Uninstall stops Aegis and removes the unit. Data, settings, ownership and permissions stay.

### Run it

Use `sudo systemctl start|stop|restart aegis`, `systemctl status aegis`, and `journalctl -u aegis` for the logs. Stopping, restarting or uninstalling the service leaves DayZ servers running. After a crash, systemd starts Aegis again in 10 seconds.

- **A shutdown or reboot of the host ends DayZ servers without an RCON shutdown.** Stop them in Aegis first.
- **A crash of Aegis can leave SteamCMD running.** End it before you start the task again. A normal stop ends it.
- The journal reports left-over processes when Aegis starts while DayZ servers run. This is expected.
- A service opens no firewall ports. Allow the Aegis port and the DayZ ports yourself.

---

## Upgrade and roll back

**Upgrade a package**

1. Stop Aegis (`Stop-Service Aegis` or `sudo systemctl stop aegis` for the service). DayZ servers keep running.
2. Keep the previous package: a rollback needs it, and not every release has package files.
3. Delete `bin/` and `app/`, then **copy** `bin/`, `app/` and `release-key.pub` of the new package in their place. Do not overwrite or move: a moved folder keeps its old permissions. Keep `manager-data/`, `aegis.conf`, `logs/` and `service/`. With the Linux service, use `sudo` and then run `sudo chown -R root:root bin app release-key.pub && sudo chmod -R u+rwX,go+rX,go-w bin app release-key.pub`, so the service account cannot change the program.
4. Start Aegis.

For a source checkout: stop Aegis, check out the new release, run `pnpm install` (and `pnpm build` for production), and start it.

If a release changes the database, the start first copies it to `manager-data/backups/database/before-<id>.sqlite` and prints the path. The copy does not include `.vault.key` and `.session.key`: back these up yourself. If the upgrade of the database fails, the database is unchanged: start the previous release again.

**Move a source install into a package**

1. Stop Aegis, both the source install and the package.
2. Delete everything inside the package's `manager-data/`. A leftover `database/manager.sqlite-wal` replaces the database you copy in: Aegis then shows the first-time setup, with no error.
3. Copy the whole content of the source install's data folder into it, including the hidden key files `.vault.key` and `.session.key`. Without `.vault.key`, stored secrets cannot be read.
4. Put the variables you used before (for example `STEAM_VAULT_KEY`) into `aegis.conf`. A package does not read `.env.local`.
5. Start the package and sign in with your existing account.

**Roll back**

If the new release printed no database copy, only go back to the previous package or release. Otherwise, you lose everything written after the upgrade, and deleted or disabled accounts, old passwords and old sessions come back. Check the accounts afterwards.

1. Stop Aegis.
2. In `manager-data/database/`, delete `manager.sqlite`, `manager.sqlite-wal` and `manager.sqlite-shm`.
3. Copy the `before-*.sqlite` file that the upgrade printed to `manager-data/database/manager.sqlite`.
4. Put the previous release back, as in the upgrade steps. Releases 0.3.0 and older open a newer database without a warning, so never skip step 3 for them. A previous package from before the Windows service needs `service uninstall` first.
5. Start Aegis.

---

## Reset a password

To reset a lost password of a `root` or `admin` account, run this in the package folder on the Aegis host, as the account that owns the data folder. If `DSM_DATA_DIR` is set only in the server's shell, set the same value for the command:

```text
./bin/aegis.sh reset-password <username>       # Linux (with the service: sudo -u <account> ./bin/aegis.sh ...)
.\bin\aegis.cmd reset-password <username>     # Windows
```

It prints a temporary password once and ends the sessions of the account. A disabled account stays disabled. A source checkout has no such command.

---

## Getting started (development)

### Prerequisites

- **Node.js:** 26 (the latest LTS). `.nvmrc` and `engines` pin it. After a Node upgrade run `pnpm rebuild better-sqlite3`.
- **pnpm:** `pnpm@12.10.1` (run `corepack enable` to get it)

### Install and run

1. **Clone the repository:**

   ```bash
   git clone https://github.com/oleh-kazban/dayz-server-manager.git
   cd dayz-server-manager
   ```

2. **Install dependencies:**

   ```bash
   pnpm install
   ```

3. **Start the development servers:**

   ```bash
   pnpm start   # web console on http://localhost:4200, backend on http://localhost:5000
   ```

   Open [http://localhost:4200](http://localhost:4200) in your browser.

4. **Sign in.** On the first start the backend creates a temporary setup account and writes its username and password to `manager-data/setup-credentials.txt`. The server log prints where the file is and when it expires. Sign in with these credentials. Aegis then opens the setup screen, where you choose the username and password of the root account. The setup account is deleted when you finish. If the setup credentials are lost or have expired (they last 60 minutes), restart Aegis to create new ones. There is no default account or password.

The web dev server proxies `/api` to the backend. To start them separately, use `pnpm start:server` and `pnpm start:web`. Settings are in [Configuration](#configuration); copy `.env.example` to `.env.local` to change them.

On Windows, run `start:web` and `start:server` from a path with an uppercase drive letter (`D:\...`). A lowercase drive breaks sign-in.

---

## Workspace Commands

| Command                | Purpose                                                                       |
| :--------------------- | :---------------------------------------------------------------------------- |
| `pnpm start`           | Cleans, then starts the web console and the backend with the core modules     |
| `pnpm start:full`      | The same, plus the modules listed in `modules-external/build-lists/full.json` |
| `pnpm start:web`       | Starts the web console development server (`http://localhost:4200`)           |
| `pnpm start:server`    | Starts the Fastify backend dev server (`http://localhost:5000`)               |
| `pnpm clean:modules`   | Removes the generated module files and `dist/`                                |
| `pnpm docs:sync`       | Regenerates the release history and copies it and the FAQs into the app       |
| `pnpm build`           | Cleans, then compiles production builds for all applications and packages     |
| `pnpm build:package`   | Builds a self-contained package for this operating system                     |
| `pnpm typecheck`       | Runs project-wide TypeScript verification (`tsc --noEmit`)                    |
| `pnpm lint`            | Runs ESLint Flat Config with module boundary and import order checks          |
| `pnpm lint:fix`        | Automatically fixes linting and import sorting violations                     |
| `pnpm format:check`    | Checks code formatting against Prettier rules                                 |
| `pnpm format`          | Auto-formats all source files with Prettier                                   |
| `pnpm check:cycles`    | Detects circular dependencies across apps and libraries (`madge`)             |
| `pnpm test`            | Runs the Vitest suites of every project                                       |
| `pnpm test:coverage`   | Runs every test suite with coverage reporting                                 |
| `pnpm storybook`       | Starts Storybook for `@aegis/ui` (`http://localhost:6006`)                    |
| `pnpm build-storybook` | Builds a static Storybook for the `@aegis/ui` component kit                   |

`pnpm start:full` stops with an error if `modules-external/` is missing. `start`, `start:full` and `build` delete all of `dist/`, so keep no server data there.

---

## Project structure

```text
dayz-server-manager/
├── apps/
│   ├── web/          # React 19 web console
│   └── server/       # Fastify backend: REST API (/api/v1) and server-sent events
├── libs/
│   ├── ui/           # @aegis/ui component kit and themes (Storybook)
│   ├── api-client/   # Typed HTTP client, one module per API area
│   ├── api-contracts/# Shared Zod request and response schemas
│   ├── database/     # SQLite schema, migrations, password hashing and the secret vault
│   ├── dayz-config/  # serverDZ.cfg parser and rules, launch command compiler
│   ├── platform/     # Process managers for Windows and Linux
│   └── rcon/         # BattlEye RCON client over UDP
├── modules/          # Core module list and the module test fixture
├── scripts/          # Module generator, cleanup and start scripts
├── screenshots/      # Images of this README
├── faq.md            # Operator cheatsheet
├── faq.uk-UA.md      # Operator cheatsheet in Ukrainian
├── history.md        # Release history (generated)
└── LICENSE
```

---

## License

This project is licensed under the [Aegis Non-Commercial License](LICENSE) — free for personal and non-commercial use; commercial use, resale, and paid hosting require prior written permission.
