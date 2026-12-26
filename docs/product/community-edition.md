# Community edition

|              |                                              |
| :----------- | :------------------------------------------- |
| **Status**   | Accepted by the owner. Steps 1 to 4 built    |
| **Verified** | Current state checked in the code 2026-12-26 |
| **Audience** | Maintainers and AI agents                    |

Builds on [modularity](modularity.md).

## 1. Goal

This repository is the community edition (CE). It contains the core and the module mechanism, and no feature module. All other features live in a private module repository and are added at build time.

## 2. What moves

| Stays in CE                                     | Leaves CE                                               |
| :---------------------------------------------- | :------------------------------------------------------ |
| Sign-in, sessions, users, profile               | Tactical map, loot heatmap, map packs                   |
| Dashboard, including CPU, memory and disk       | Expansion features, including the `expansion-ai` module |
| Lifecycle, players, mods, logs                  | Telemetry page (`/system`)                              |
| Maintenance, backups, server and Steam settings | Discord notifications                                   |
| Module mechanism and the Modules page           | `types.xml` and `cfgspawnabletypes` workbenches         |

What happened to each leaving feature:

| Feature               | Before the split                                     | Now                                             |
| :-------------------- | :--------------------------------------------------- | :---------------------------------------------- |
| Map and loot heatmap  | Built in core                                        | Moved to the `world` module, private repository |
| Expansion map layers  | Parsers in the map code, three layer ids in a module | Moved with the map and `expansion-ai`           |
| Telemetry page        | Placeholder page                                     | Deleted                                         |
| Discord notifications | Placeholder page and a feature flag                  | Deleted                                         |
| Workbenches           | Two placeholder pages and a feature flag             | Deleted                                         |

A deleted placeholder becomes a module when its feature is built. There is nothing to move for it now.

Three things look like the leaving features and stay:

- Host and process sampling (`services/telemetry`), which feeds the dashboard.
- The removal of Discord webhook addresses from log exports.
- The ADM line parser, which the logs and the map both use.

The other placeholder pages (audit, operators, application settings, automation) stay. They are not in the list of leaving features.

Code already published on `master` stays in the public history. The split applies from this change on.

## 3. Acceptance criteria

- AC-1: A CE build has no tactical map, loot heatmap, map pack, Expansion, Telemetry, Discord or workbench menu item, page, API route, string or bundled code. One exception: the module mechanism keeps the menu section titles "World" and "Expansion". A section with no item is hidden.
- AC-2: A CE build has every core feature working as before, the dashboard cards included.
- AC-3: A CE build passes type check, lint, tests and coverage with no private repository present.
- AC-4: A build that lists the `world` module has the tactical map, loot heatmap and map pack import with the same behaviour as today.
- AC-5: In that build, `expansion-ai` hides and shows its three map layers as today.
- AC-6: With `world` Off for a server, its menu items, pages and per-server routes are gone for that server.
- AC-7: Existing map packs keep working after the change. No pack is imported again.
- AC-8: A private module uses core only through `@aegis/module-api`, `@aegis/ui` and `@aegis/api-contracts`. Lint fails on any other core import.
- AC-9: The private repository's checks run against a named CE commit.

## 4. Design

### Modules

| Module         | Contains                                                                    | Requires         |
| :------------- | :-------------------------------------------------------------------------- | :--------------- |
| `world`        | Map and loot pages, map packs, all overlay parsers, telemetry-mod positions | nothing          |
| `expansion-ai` | A manifest: the AI layer ids. Later the patrol editor                       | `ai_scripts.pbo` |

`world` is one module because the two pages share the map canvas and the map packs, and modules do not import each other. With no required addon, Auto is always active.

The map drops the layers of inactive modules by layer id, as today. `expansion-ai` needs no code and no import from `world`. Other Expansion layers (zones, traders, quests, airdrops) can get their own switches later in the same way.

### Additions to the module mechanism

The mechanism today cannot hold `world`. It needs:

| Addition         | Today                         | Change                                                                               |
| :--------------- | :---------------------------- | :----------------------------------------------------------------------------------- |
| Server entry     | None                          | `@aegis/module-api/server`: see below                                                |
| Web entry        | None                          | `@aegis/module-api/web`: see below                                                   |
| Appliance routes | Per-server routes only        | A module may export `appRoutes`, mounted at `/api/v1/modules/<id>`, authenticated    |
| Pages            | One page and one menu item    | A list of pages at `/modules/<id>/<page>`, each with an optional menu item           |
| Menu section     | Always `Expansion`            | The menu item names its section: `overview`, `world`, `configuration` or `expansion` |
| Strings          | Only the module and menu name | The web part exports its `en-US` and `uk-UA` dictionaries; core registers them       |
| Errors           | Codes and texts live in core  | A module owns its error codes, their texts and their contracts                       |

The server entry exposes what `world` uses, and no more:

- the database and the server table (no `world` code reads the mod tables),
- the module data folder (map packs stay where they are on disk),
- the inactive layer ids of a server,
- the role guard, the API error response and `ServiceError`,
- the ADM line parser.

The web entry exposes: the API request function, the active server, the page container and the no-server state, the success and error toasts, and a test kit. The server side has a test kit too, because module tests import no core code.

Routes move:

| Today                           | After                                       |
| :------------------------------ | :------------------------------------------ |
| `/world/map`, `/world/loot`     | `/modules/world/map`, `/modules/world/loot` |
| `/api/v1/maps/...`              | `/api/v1/modules/world/maps/...`            |
| `/api/v1/servers/:id/world/...` | `/api/v1/servers/:id/modules/world/...`     |

Old web addresses are not redirected.

### Private repository

It is cloned into `modules-external/`, one folder per module at its root, plus the build lists:

```text
modules-external/          a clone of the private repository
  world/
  expansion-ai/
  build-lists/full.json    passed with AEGIS_MODULES_FILE
```

A build takes `modules/build-list.json` plus the modules of the list that `AEGIS_MODULES_FILE` names. An id in both lists is an error. A list may be an object with `modules` and an optional `edition` name (1 to 8 Latin letters, digits and single spaces). The app shows that name, else `CE`.

A full build is one command in a checkout of the private repository, `node build.mjs full`: it clones that repository into `modules-external/` of this one when needed, then builds with the list. `pnpm install` runs first, by hand. The private repository's CI checks both modules against a pinned commit of this repository.

Module npm dependencies stay in the CE `package.json` (today: `leaflet`). A separate package file would change the lock file in every full build. An unused package does not reach a CE bundle.

### CE cleanup

- `modules/build-list.json` becomes empty. The Modules menu item hides itself.
- Remove the routes, menu items, breadcrumbs, strings and the flags `worldMap`, `economyWorkbench`, `discordNotifications`, and `/system`.
- Tests of the mechanism use fixture modules, not `expansion-ai`.
- Update the README, its two map screenshots, [feature map](feature-map.md), [vision and scope](vision-and-scope.md), [modularity](modularity.md) and the architecture documents.
- Backlog items for leaving features move to the private repository.

## 5. Delivery order

1. The mechanism additions, proven with a fixture module.
2. Move the map into `modules/world/` in this repository, still listed. Behaviour does not change, so the existing tests prove the move.
3. Create the private repository. Move `world` and `expansion-ai` there and check AC-4 to AC-9. This step also empties the core list, removes the two folders here and moves the specs that used them to fake modules. The placeholder pages and flags, the README, the screenshots and the wider documents are step 4.
4. CE cleanup (AC-1 to AC-3).
5. Merge `feature/modularity` into `master`.

Steps 1 and 2 are the large ones.

## 6. Open questions

1. Answered: Vite, Tailwind and TypeScript resolve `leaflet` and its CSS from a module in `modules-external/`.
2. The patrol editor draws on the map that `world` owns, and modules do not import each other. Decide with its requirements. Recommended: a declared dependency in the manifest, limited to one public entry of `world`.
