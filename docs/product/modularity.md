# Modularity

|              |                                                                  |
| :----------- | :--------------------------------------------------------------- |
| **Status**   | Accepted by the owner. Delivery steps 1 to 4 are built           |
| **Verified** | Against the code and a local Expansion Bundle server, 2026-12-24 |
| **Audience** | Maintainers and AI agents                                        |

## 1. Goal

Some features are useless on servers that do not run the mod they edit. An operator sees only what works on their server and what they want to use. A build contains only the modules it lists.

## 2. Terms

| Term             | Meaning                                                                            |
| :--------------- | :--------------------------------------------------------------------------------- |
| **Core**         | Always present: dashboard, lifecycle, settings, mods, players, logs, backups, auth |
| **Module**       | A feature that can be turned off for a server, or left out of a build, as one unit |
| **Requirement**  | What a module needs on a server, for example Expansion AI                          |
| **Contribution** | What a module adds: menu item, page, server routes, map layers                     |
| **Active**       | In the build, and for this server either set to On, or set to Auto and detected    |

A module is not the same as a menu item. It can add none, one or several, and it can add parts to core pages.

## 3. Decisions

| Id  | Decision                                                                              | State   |
| :-- | :------------------------------------------------------------------------------------ | :------ |
| D1  | Modules are compiled into the build. No module federation and no runtime plugins      | Decided |
| D2  | A module that is not active shows nothing: no menu item, page, button or map layer    | Decided |
| D3  | A build takes an explicit list of module ids. A folder that is not listed is not used | Decided |
| D4  | Core never imports a module. A module does not import another module                  | Decided |
| D5  | State is per server: Auto (default), On or Off                                        | Decided |
| D6  | One settings page lists every module in the build, also the inactive ones             | Decided |

D6 is the one exception to D2. Without it an operator cannot turn a module back on.

## 4. Scope

**In the first version**

- The module mechanism: manifest, build list, detection, per-server state, server and web gates.
- The settings page (D6).
- The module `expansion-ai`. It owns the existing AI map layers: AI Patrols, Dynamic Gas AI and AI Roaming. Its code is in the private module repository.
- The module `world`, added by [community edition](community-edition.md) step 2. It owns the tactical map, loot heatmap and map packs, requires no addon, and keeps the packs in `<dataDir>/maps`. Its code is in the private module repository.

**Not in the first version**

- The patrol editor. It is the next item of `expansion-ai` and needs its own requirements.
- Turning the economy editor or Discord into modules. See [community edition](community-edition.md).
- Database tables owned by a module.
- Dependencies between modules.

## 5. Requirements

### Acceptance criteria

- AC-1: On a server with an enabled mod that contains Expansion AI, `expansion-ai` in Auto is active.
- AC-2: On a server without it, `expansion-ai` in Auto is not active: the tactical map shows none of its three layers, even when patrol files are still on disk.
- AC-3: Off hides the same on a server that has Expansion AI. On shows the layers when detection fails.
- AC-4: The state of one server does not change another server.
- AC-5: A request to a route of an inactive module answers 404 with `MODULE_UNAVAILABLE`. A request without a session answers 401, as on every other route.
- AC-6: Changing a module's state shows a green toast and updates the menu and the map without a reload. A failure shows a red toast.
- AC-7: Changing the state never creates, changes or deletes a game file.
- AC-8: A build whose list does not name a module contains none of its code, in the server bundle and in the web bundle.
- AC-9: A build with an empty list starts, passes type checks, and shows no trace of modules except an empty settings page.
- AC-10: An import from core into a module, or from one module into another, fails the lint check.

### Non-functional

- Only `root` and `admin` read and change module state (the default role gate).
- All new text exists in `en-US` and `uk-UA`.
- Detection reads file names only. It does not open or parse mod files.

## 6. Design

### Layout

```text
modules/                  modules in this repository
  <id>/
    manifest.ts           pure data: id, names, requirement, owned map layers
    contracts/            Zod schemas
    server/               Fastify plugin
    web/                  page and menu name
modules-external/         ignored by git; same shape per module
modules/build-list.json   core list: ids in every build
```

`server/`, `web/` and `contracts/` appear only when the module needs them. `expansion-ai` starts with a manifest alone.

A build list is a JSON array of ids (lowercase letters, digits and hyphens), or an object with `modules` and an optional `edition` name. The app shows that name, else `CE`. A build takes the core list plus the list that `AEGIS_MODULES_FILE` names. `world` and `expansion-ai` live in the private module repository, which is cloned into `modules-external/`.

### Entry points

A module uses core only through these imports, `@aegis/ui`, `@aegis/api-contracts`, installed packages and its own files.

- `@aegis/module-api`: Types only: `ModuleManifest`, `LocalizedText`, `ModuleErrorCodes`, `ModuleMessages`, `UkDictionary`.
- `@aegis/module-api/server`: `ModuleRoutes`, `ModuleContext`, the `servers` table, `requireAdmin`, `ServiceError`, `sendApiError`, `sendServiceFailure`, `parseAdmLine`, `setAuditTarget`.
- `@aegis/module-api/web`: `api`, `ApiError`, `useActiveServer`, `PageContainer`, `EmptyServersState`, toasts, `resolveApiErrorMessage`, `moduleQueryKey`, `defineMessages`, page types.
- `@aegis/module-api/server/testing`: Test kit for server parts.
- `@aegis/module-api/web/testing`: Test kit for web parts.

The entries are aliases into `apps/server` and `apps/web`. The server entry passes no configuration or secret; the web entry passes no session token. Modules are compiled, trusted code, so this limits mistakes, not hostile code.

### Manifest (sketch)

```ts
export const manifest: ModuleManifest = {
  id: 'expansion-ai',
  name: { 'en-US': 'Expansion AI', 'uk-UA': 'Expansion AI' },
  requires: { addons: ['ai_scripts.pbo'] },
  mapLayerIds: ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'],
};
```

### Build

A script reads the build lists and writes git-ignored files that import the listed modules: one for the server, one for the web, and one CSS file with an `@source` line per module. Tailwind skips git-ignored folders, so external modules get no styles without it. The script runs before `serve`, `build`, `typecheck` and `test`. A list of extra modules is passed with the `AEGIS_MODULES_FILE` environment variable. It adds to the core list and must not repeat an id of it.

### Detection and state

- A requirement is met when a mod that the server loads (an enabled entry of `server_mods` that is not client-optional) has the named addon file in `<installPath>/<folder>/addons`. `<folder>` is the one server start resolves, so a renamed folder still counts. An entry without a folder name never counts. The `addons` folder and the file name are matched without regard to case. Expansion ships as one bundle, so a mod id alone does not tell which parts are present; the bundle contains `ai_scripts.pbo`.
- A module with no required addon is always detected, also when the install path is empty or relative. A path that is not absolute is never read.
- A mod that Aegis does not list (for example, on a server started outside Aegis) is not seen. On covers that case.
- A new migration adds `server_module_settings (server_id, module_id, state)` with the states `on` and `off`. No row means Auto. Rows are deleted with their server.

### API

| Route                                       | Does                                                         |
| :------------------------------------------ | :----------------------------------------------------------- |
| `GET /api/v1/servers/:id/modules`           | Per module in the build: `id`, `state`, `detected`, `active` |
| `PUT /api/v1/servers/:id/modules/:moduleId` | Sets `auto`, `on` or `off`. An unknown id answers 404        |
| `/api/v1/servers/:id/modules/:moduleId/...` | The module's own routes                                      |

The schemas of the first two go into `libs/api-contracts` and `libs/api-client`. An id that is not in the build answers 404 `MODULE_UNAVAILABLE` on the `PUT`.

### Server gate

Core registers each module plugin under its own prefix and adds, in this order, `app.authenticate` and the active check for the whole plugin. A module cannot forget either. A module's `server/index.ts` exports `routes`, `appRoutes` or both; a server part with neither stops the start. Each plugin receives `ModuleContext` as its options: the database, the module's data folder and the inactive map layer ids of a server. The module root (`modules/:moduleId`) is reserved for the state `PUT`: a route of `routes` must be below it. Because the prefix of `routes` starts with `/api/v1/servers/:id`, the backup lock also covers its writes. The state `PUT` changes no server file, so it joins the routes that stay open during a backup. Accepted writes of a module route are recorded in the audit log without any module code; `setAuditTarget` names an item that only the result knows.

`appRoutes` belong to no server and are mounted at `/api/v1/modules/<id>`. They require a session and pass the role gate, with no active check, and the backup lock does not cover them.

The data folder is `<dataDir>/modules/<id>`, or the top-level folder the manifest names in `dataFolder`. Core refuses `database`, `backups`, `archives`, `steamcmd`, `modules`, a name outside `a-z0-9-` and a name two modules share. The module creates the folder on its first write.

For map layers, the tactical state response drops the `mapLayerIds` of inactive modules. The parsers are in the `world` module.

### Web

- One query per active server returns the module list. Menu and pages read it. While it loads, module items are hidden. A state change, a mod change, a finished download and a server settings save refresh it and every query keyed with `moduleQueryKey(serverId, '<module id>', ...)`.
- `web/index.ts(x)` of a module exports `pages` and optionally `messages`. A page has an `id`, a `title` (breadcrumb and tab title), a `Component` and optionally `menu: { section, label, icon }` with the section `overview`, `world`, `configuration` or `expansion`. Names are in `en-US` and `uk-UA`.
- A page lives at `/modules/<id>/<page>`. It draws its own container and heading, and the no-server state when `serverId` is null. An inactive or unknown module, an unknown page and the bare `/modules/<id>` redirect to the dashboard.
- Module menu items follow the core items of their section, in build-list order and then page order. A section that core hides by flag still shows its module items. With no server there are no module items.
- `messages` comes from `defineMessages(en, uk)`, which fails the type check on a missing key or plural form. The texts live in the i18next namespace of the module id. `errors.<CODE>` and `notifications.<CODE>` entries name the module's codes; a code that core or another module uses stops the web start. The module adds its error codes to `ModuleErrorCodes` in `contracts/` and its dictionary type to `ModuleMessages` in `web/`.
- The settings page is `/settings/modules`, with one Auto / On / Off control per module and the text "Detected" or "Not detected". A module with no required addon has no such tag. Its menu item is hidden in a build without modules.
- The entries expose what the first modules need and grow on demand.
- The constant `ModuleFlags` in `core/features` stay as they are until those features become modules.

### Conventions this changes

A module keeps its own Zod schemas and API calls in its folder instead of `libs/api-contracts` and `libs/api-client`, so that leaving it out removes them. The browser and Node boundaries apply to `web/` and `server/` as they do to `apps/`. Update [conventions](../engineering/conventions.md) when this is built. The route drift and role gate tests must include module routes.

### Fixture module

`modules/fixture/` proves the entry points. The core list does not name it. Run it with `AEGIS_MODULES_FILE=modules/fixture/build-list.json`.

## 7. Delivery order

1. Build list, script, lint rules and tests for AC-8 to AC-10. Check first that Tailwind, Vite, esbuild and TypeScript accept the two module folders, including when `modules-external/` does not exist.
2. Detection, state, API and the server gate (AC-1 to AC-5, AC-7).
3. Settings page, menu and map behaviour (AC-6).
4. Patrol editor, from its own requirements.

## 8. Open questions

1. Does a standalone Expansion AI mod (not the bundle) ship `ai_scripts.pbo`? Not verified.
2. The patrol drawing proof of concept on the tactical map is not gated. Is it removed when the editor gets its own page?
