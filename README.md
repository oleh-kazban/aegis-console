# Aegis: DayZ Server Manager

[![CI](https://img.shields.io/github/actions/workflow/status/oleh-kazban/aegis-console/ci.yaml?branch=master&label=CI&logo=github)](https://github.com/oleh-kazban/aegis-console/actions/workflows/ci.yaml)
[![PR Validation](https://img.shields.io/github/actions/workflow/status/oleh-kazban/aegis-console/pr-validation.yaml?label=PR%20Validation&logo=github)](https://github.com/oleh-kazban/aegis-console/actions/workflows/pr-validation.yaml)
[![License: Non-Commercial](https://img.shields.io/badge/License-Non--Commercial-blue.svg)](./LICENSE)

Running a DayZ server usually means juggling batch scripts, editing large config files by hand, and hoping a missing bracket does not break the server. When a server crashes at 2 AM or a mod update quietly breaks compatibility, you dig through raw log files to find out why.

**Aegis** is a self-hosted web console for administering DayZ Dedicated Servers, on Windows x64 and Linux x64. It runs on the same machine as the game server, supervises the process, edits its configuration safely, and manages Steam Workshop mods. It is built on four pillars: security, consistency, comfort for the people who run servers, and a modern interface.

> **This repository is Aegis CE**, the community edition: the core console and the module mechanism, with no feature module. The running app shows the name.

> **Status: early development.** Aegis is not ready for production use. Most of the console is built. A few pages are still placeholders, and some features are planned. This README says which is which.

## Table of Contents

- [What works today](#what-works-today)
- [Themes](#themes)
- [Responsive layout](#responsive-layout)
- [What is not built yet](#what-is-not-built-yet)
- [Modules](#modules)
- [Aegis Pro](#aegis-pro)
- [Documentation](#documentation)
- [How it works](#how-it-works)
- [Technical Stack](#technical-stack)
- [Getting started (development)](#getting-started-development)
- [Workspace Commands](#workspace-commands)
- [Project structure](#project-structure)
- [License](#license)

## What works today

The screenshots come from the running console with demo data, in the default light theme, Namalsk Day. Some sidebar entries are placeholder pages, see [What is not built yet](#what-is-not-built-yet).

### Sign-in and sessions

Password sign-in with short-lived tokens, a profile page and password change.

![The sign-in page](docs/screenshots/sign-in.jpg)

Your profile lists your active sessions, and you can revoke any of them.

![The profile page with password change and the list of active sessions](docs/screenshots/sessions.jpg)

### Servers

Register a server, set its ports and BattlEye RCON, check its paths on disk, and pick the active server.

![The Server Settings page with general information, network settings and file paths](docs/screenshots/server-settings.jpg)

### Server lifecycle and safe shutdown

Start, stop, restart and force-stop the server from the browser, with live status. A stop asks the game to shut down through BattlEye RCON (`#shutdown`) so it can save its world, and only kills the process if it does not exit in time. You can also schedule a delayed stop or restart. If Aegis restarts, a running game server keeps running and Aegis finds it again.

![The Maintenance page with a running server and its lifecycle controls](docs/screenshots/server-lifecycle.jpg)

You can also set daily restart times, with countdown warnings sent to players over RCON.

### Players

One table of connected and previously seen players, with search and filters. Kick, ban and manage the whitelist from the browser.

### Server logs

Read the RPT, ADM, script and crash logs in the browser. Search a whole file, with regular expressions if you need them, filter by warnings and errors, see repeated issues grouped, view admin log lines as structured events, and download a file or an incident report.

![The Server logs page showing an ADM log with connects, chat, hits and a kill](docs/screenshots/server-logs.jpg)

### Log rotation and archiving

Old logs are packed into daily `.zip` archives and excess crash dumps are removed, on demand or automatically after a server stop and once a day. A dry run shows what will happen before anything is deleted. Archives can be downloaded, restored into `profiles/` or deleted. Automatic cleanup is off until you enable it.

![The log rotation card with storage totals, the retention policy, a dry-run preview and the list of archives](docs/screenshots/log-rotation.jpg)

### `serverDZ.cfg` editor

Syntax and value checks while you type, a lock so two operators do not edit at once, atomic saves with a backup, and a history of revisions you can restore.

![The serverDZ.cfg editor with a live check error on maxPlayers](docs/screenshots/serverdz-editor.jpg)

### Launch command

A preview of the exact command that starts your server, built from your options and mod list. There is no free-text argument field, so a typo cannot add an unsafe argument.

![The engine launch parameters and the compiled launch command](docs/screenshots/launch-command.jpg)

### Mods

Add Workshop and local mods, set their load order, search and look up Workshop items and collections, check for updates, and import or export a launcher preset.

![The Mods page with the mod list, load order, sync status and launch flags](docs/screenshots/mods.jpg)

### Steam

Store SteamCMD settings and credentials (encrypted), sign in with Steam Guard, and run a diagnostics check.

![The SteamCMD diagnostics dialog with the check results](docs/screenshots/steam-diagnostics.jpg)

### In-app help

An operator cheatsheet and the release history, available on every page.

![The help window with the operator cheatsheet](docs/screenshots/help.jpg)

### Languages

English and Ukrainian. Each operator picks a language in their profile; until then the console follows the browser language.

![The Maintenance page in Ukrainian](docs/screenshots/ukrainian.jpg)

## Themes

Aegis supports multiple themes, and each operator picks one in their profile. The defaults are Namalsk Day (light) and Namalsk Night (dark). Here is the same page in both:

<table>
  <tr>
    <th width="50%">Namalsk Day</th>
    <th width="50%">Namalsk Night</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/mods.jpg" alt="The Mods page in the light Namalsk Day theme"></td>
    <td><img src="docs/screenshots/mods-dark.jpg" alt="The Mods page in the dark Namalsk Night theme"></td>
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

![The Mods page on a wide screen, with the sidebar and all columns visible](docs/screenshots/size-wide.jpg)

### Narrow (1024 px)

![The Mods page in a narrow window, with the sidebar and wrapped toolbar buttons](docs/screenshots/size-narrow.jpg)

### Tablet (768 px) and mobile (390 px)

Below 1024 px the sidebar moves into a menu.

<table>
  <tr>
    <th>Tablet</th>
    <th>Mobile</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/size-tablet.jpg" alt="The Mods page at tablet width" width="520"></td>
    <td valign="top"><img src="docs/screenshots/size-mobile.jpg" alt="The Mods page at phone width" width="264"></td>
  </tr>
</table>

## What is not built yet

These are planned. Some pages exist in the console as placeholders.

- Restore of a server from a backup, backup download and server wipe
- Downloadable releases, installers, a Linux (systemd) service, and in-app updates. You can [build a self-contained package](docs/engineering/getting-started.md#package-install-run-stop-variables) for Windows or Linux yourself. The Windows package can [run as a service](docs/engineering/getting-started.md#windows-service)
- More languages (Polish, German, Italian and French)

The full list, with status, is the [feature map](docs/product/feature-map.md). Finished work is listed in the [release history](history.md).

## Modules

A module adds menu items, pages and API routes at build time. An administrator can switch an installed module on or off for each server. See [modularity](docs/product/modularity.md).

## Aegis Pro

Aegis Pro is Aegis CE plus the modules below. Their code is not part of this repository.

| Module       | What it adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| World map    | **Tactical map:** player positions, combat and death events, and mission overlays such as world events and spawn points, on the terrain of your server's map. Positions come from the admin log, or live from the optional [Aegis Telemetry Mod](#companion-tools), which also reports vehicles.<br>**Loot heatmap:** where the central economy can spawn loot, filtered by item, category and usage, with items that never spawn and gas zones.<br>**Map packs:** import maps made with [Aegis Map Packer](#companion-tools). Maps are not bundled. |
| Expansion AI | Tactical map layers for DayZ Expansion AI: patrols, dynamic gas zone AI and roaming areas. It needs the Expansion AI addon on the server.                                                                                                                                                                                                                                                                                                                                                                                                            |

### Tactical map

See where your players are and where they fought, on the terrain of your own server, with the mission's world events and player spawn points as overlays you can switch. Search for a player, measure a distance, or copy the coordinates under the cursor.

![The tactical map of Chernarus with named player positions, a 1 km grid and the player list](docs/screenshots/tactical-map.jpg)

### Loot heatmap

Check your loot economy before your players do. Search for an item to see the buildings where it can spawn, narrow the map by category and usage, list the items that never spawn, and lay the gas zones on top.

![The loot heatmap of Chernarus showing the spawn places of the AKM, with the item finder and filters](docs/screenshots/loot-heatmap.jpg)

### Companion tools

Optional standalone repositories that extend Aegis Console without bundling copyrighted game assets or requiring players to download extra mods:

- **[Aegis Map Packer](https://github.com/oleh-kazban/aegis-map-packer)** — Standalone CLI tool (and single-file `.exe` builder) that generates DayZ Map Pack (`.zip`) archives with WebP tile pyramids and landmarks directly from your local DayZ + DayZ Tools installation (official or modded PBOs) or custom square map images.
- **[Aegis Telemetry Mod (`@AegisTelemetry`)](https://github.com/oleh-kazban/aegis-telemetry-mod)** — Lightweight, 100% server-side DayZ mod (`-serverMod=@AegisTelemetry`) that exports live player positions, headings, vitals, optional Terje Medicine/Radiation stats, and active vehicle locations for live maps — players never need to subscribe to or download it.

---

## Documentation

- **[Operator cheatsheet and FAQ](faq.md):** default ports, why a graceful shutdown matters, how mod signature keys work, and what to back up. Also [in Ukrainian](faq.uk-UA.md).
- **[Release history](history.md):** completed work, generated from the backlog.
- **In-app help:** press <kbd>Shift + ?</kbd> anywhere in the console, or use the help icon in the header.
- **[Project documentation](docs/README.md):** architecture, conventions and the product plan, for people who work on Aegis.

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

Settings, environment variables and Windows notes are in [getting started](docs/engineering/getting-started.md).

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
├── docs/             # Project documentation
├── faq.md            # Operator cheatsheet
├── faq.uk-UA.md      # Operator cheatsheet in Ukrainian
├── history.md        # Release history (generated)
└── LICENSE
```

---

## License

This project is licensed under the [Aegis Non-Commercial License](LICENSE) — free for personal and non-commercial use; commercial use, resale, and paid hosting require prior written permission.
