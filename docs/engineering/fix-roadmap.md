# Fix Roadmap

|              |                                                                                              |
| :----------- | :------------------------------------------------------------------------------------------- |
| **Status**   | Delivered. R1 to R15 are merged. What is left is in section 8                                |
| **Verified** | Against the [tech debt register](../tech-debt.md) and the merged pull requests on 2026-12-08 |
| **Audience** | Maintainers and AI agents                                                                    |

This roadmap puts every finding of the first audit pass into one ordered list of work packages. It changes no code. Each package is approved before it starts, and runs through the delivery flow in [CLAUDE.md](../../CLAUDE.md). The [UI kit fix plan](ui-kit-fix-plan.md) keeps the detail of the ten UI kit packages, and this roadmap places them among the others.

## 1. What the register held at the audit

| Area                                        | Findings | High | Medium | Low |
| :------------------------------------------ | -------: | ---: | -----: | --: |
| UI kit (`TD-UI`, two more are closed)       |       73 |    4 |     46 |  23 |
| Server (`TD-SRV`)                           |       17 |    0 |      6 |  11 |
| Web app (`TD-WEB`)                          |       12 |    1 |      8 |   3 |
| Libraries (`TD-LIB`)                        |        6 |    0 |      1 |   5 |
| Other items (`TD-01` to `TD-14`)            |       14 |    0 |      7 |   7 |
| Security (private, not listed in this file) |       10 |    - |      - |   - |

## 2. How the order was chosen

1. **Security and data safety first.** An unfixed weakness or a way to lose data comes before comfort.
2. **Breakage the operator meets today.** A blank page, a stale error, a misleading control, a page that cannot be used with a keyboard.
3. **Foundations that later work needs.** Tokens, the `Button`, shared building blocks, the role model and the service layer. Doing them early avoids doing the same change twice.
4. **Larger structural work**, then **the rest of the UI kit**, then **translations and guardrails**.
5. **Effort breaks ties.** A small fix goes before a large one of the same weight. Sizes: S is a few commits, M is one to two weeks of focused work, L is longer. They are not estimates.

## 3. The packages

| #   | Package                                    | Findings                                                                                                        | Size | Depends on | Wave | Status                                                       |
| :-- | :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------- | :--- | :--------- | :--- | :----------------------------------------------------------- |
| R1  | Security hardening                         | The private list (`.agents/security-notes.md`). The first item is the one the product owner named               | M    | none       | 0    | Done (#102, #104, #105, #111, #113); follow-ups in section 8 |
| R2  | App shell fixes                            | `TD-WEB-001`, `002`, `003`, `007`, `011`                                                                        | S    | none       | 1    | Done (#114)                                                  |
| R3  | Data freshness and error messages          | `TD-WEB-005`, `008`, `009`, `014`, `TD-LIB-002`                                                                 | M    | none       | 1    | Done (#116)                                                  |
| R4  | Server registration and data location      | `TD-WEB-004`, `TD-SRV-001`, `002`, `008`, `013`, `TD-03`                                                        | M    | none       | 1    | Done (#117)                                                  |
| R5  | Accessibility fixes in components in use   | `TD-LIB-001`, `TD-UI-047`, `049`, `052`, `053`, `055`, `059`, `071` (package 1 of the UI kit plan)              | M    | none       | 1    | Done (#119)                                                  |
| R6  | Contracts and constants cleanup            | `TD-13`, `TD-12`, `TD-09`, `TD-10`, `TD-14`, `TD-LIB-004`, `TD-SRV-017`                                         | M    | none       | 2    | Done (#120)                                                  |
| R7  | Roles and first-run setup                  | `TD-01`, `TD-07`, `TD-LIB-005`, and new backlog items (root, setup screen, operators page, reset command)       | L    | R1         | 2    | Done with R1 (#102); two features left, section 8            |
| R8  | UI foundations                             | UI kit packages 2, 3 and 4: tokens, `Button`, shared building blocks                                            | L    | R5         | 2    | Done (#122 to #125)                                          |
| R9  | Server structure                           | `TD-SRV-003`, `004`, `005`, `006`, `007`, `009`, `010`, `011`, `012`, `014`, `016`, `TD-LIB-004` (dates)        | L    | R4, R6     | 3    | Done (#121)                                                  |
| R10 | Modals and overlays                        | UI kit package 6, `TD-WEB-006`                                                                                  | L    | R8         | 3    | Done (#126 to #128)                                          |
| R11 | Web structure and notifications            | `TD-WEB-010`, `012`, `TD-08`                                                                                    | L    | R3, R8     | 3    | Done (#129 to #131)                                          |
| R12 | Forms, data display, editor and log viewer | UI kit packages 5, 7 and 8                                                                                      | L    | R8, R10    | 4    | Done (#133 to #136)                                          |
| R13 | Translations                               | UI kit package 9 and the app's own strings: English and Ukrainian (machine translation); pl, de, it, fr later   | M    | R12        | 5    | Done (#141 to #143)                                          |
| R14 | Guardrails                                 | UI kit package 10, `TD-11`, `TD-UI-018` lint rule, the non-null rule                                            | S    | R13        | 5    | Done (#145)                                                  |
| R15 | Small items                                | `TD-02` fonts, `TD-05` quote rotation, `TD-06` fixture name, `TD-15` toggle, `TD-WEB-016`, `TD-LIB-003` (later) | S    | any        | 5    | Done (#146)                                                  |

Already done: `TD-04` (the README was rewritten), and `TD-UI-001` and `TD-UI-002` (fixed).

### Why this order

- **R1 first.** It is the only package about an unfixed weakness. It is decided that the insecure start-up defaults come first inside it. The details stay private until the fixes ship.
- **R2 to R5 are independent and small.** Each fixes something that is wrong today, none needs a foundation, and they can run in any order or in parallel branches. R2 is the cheapest and removes the only `High` item in the web app.
- **R6 and R7 prepare the server work.** The shared constants and one role check must exist before the server is split into services (R9). R7 was delivered inside R1: the start-up defaults and the role model turned out to be one problem ([identity and first-run setup](../product/identity-and-first-run.md)).
- **R8 before R10 to R12.** Tokens and the `Button` come first because every other component uses them.
- **R10 (modals) touches the most code,** nine modals in the app, so it goes after the foundations and before the controls that live inside modals.
- **R13 and R14 come last** because strings and rules stop changing only when the components are done.

## 4. What each package contains

- **R1 Security hardening (done).** Start-up defaults, sign-in and session handling, response headers, the Steam login handling. The list and the reasoning are in a private note. The Steam login follow-ups found during the review are fixed in `bugfix/steam-login-follow-ups`: the username and password rules, the process-group stop, SteamCMD's own `HOME` on Linux and its environment without Aegis secrets.
- **R2 App shell fixes.** A not-found page, one browser title per route, a heading on the empty states, removal of the header search box until search exists, and no raw internals on the dashboard.
- **R3 Data freshness and error messages.** Invalidate the config query when a server changes, readable network errors, a connection indicator in the header, specific messages instead of generic ones, and a timeout in the HTTP client. _Done:_ the global query error handler (`TD-WEB-014`) joined the package.
- **R4 Server registration and data location (done).** A warning (not a refusal) when the install path is missing, one `DSM_DATA_DIR` setting for the database, the vault key and the backups, the Node version pinned with a clear error when the native module needs a rebuild, and an explicit step for syncing the config file into the database instead of a `GET` that writes.
- **R5 Accessibility fixes in components in use (done).** The parser depth limit, a focusable read-only editor and diff, a focusable and correctly named table region, the column menu focus, tabs that scroll, the notification panel width, and pagination that wraps and keeps focus.
- **R6 Contracts and constants cleanup (done).** One definition for each path rule, port default, password rule and timeout, and removal of the error codes nothing emits.
- **R7 Roles and first-run setup (done with R1).** One central `requireRoot`, no seeded account, and a setup screen with a one-time token, built as slices 2 and 3 of [identity and first-run setup](../product/identity-and-first-run.md). The operators page and the host command to reset the root password were moved out of scope there and are new features (section 8).
- **R8 UI foundations (done).** Named tokens, one focus ring, one label and hint style, the typed icon-only `Button`, `useMergedRef`, one field shell, one popup surface, one spinner and one tone map.
- **R9 Server structure (done).** Services for servers, mods and Steam settings, one SSE writer and one session helper, one validation style, session cleanup, `trustProxy`, a builder for the path inspector, and the smaller hygiene items.
- **R10 Modals and overlays (done).** One `Modal` on the native `<dialog>`, the confirm flow that stays open with a spinner, toasts and popups in the top layer, errors that stay until dismissed, and focus moved into every dialog.
- **R11 Web structure and notifications (done).** Part A: toasts for request results, the bell for background events with a stored history, and no error toast for a failure the form shows inline. Part B: the mods views (`ModsView`, `AddModModal`, `ImportModsModal`) split into data hooks, form hooks and parts, and the import dialog follows the inline-error rule. Part C: `SteamSettingsView` and `ServerSettingsView` split the same way, the session storage log text fixed, and the profile mutations documented.
- **R12 Forms, data display, editor and log viewer (done, parts A to D).** Part A (basic controls): `PasswordInput` props, `Select` split and render props, redundant ARIA removed, `Toggle` colors. Part B (composite controls): `TagSelect`, `TagInput`, `Autosuggest`, `DatePicker` with locale, `FileUploader`. Part C (data display): `StatusTag`, `Tag`, `KpiCard`, `HeroBanner`, `ProgressBar`, `Skeleton`, `Card`, `Table` loading state and sort type, `Tabs`, `Breadcrumbs` in the header, column-move announcement. Part D (editor and logs): kit search panel, `CodeEditor` field props, `CodeDiffView` unified fallback and markers, `LogViewer` live region, height and severity. Requirements: [UI controls and data display](../product/ui-controls-and-data-display.md).
- **R13 Translations (done).** Message provider and strings for the kit and the app, with plural-aware messages. English and Ukrainian; requirements in [translations](../product/translations.md). Polish, German, Italian and French follow later (`DSM-00327`).
- **R14 Guardrails (done).** Lint rules and checks that stop the drift from coming back: arbitrary Tailwind values, `customClassName` and fixed kit `data-testid` fail `pnpm lint`; unit tests check `var(--name)` references, client routes against the server, and live event names against the contracts. Requirements in [guardrails](../product/guardrails.md). Type-aware rules run apart from `pnpm lint`, in `pnpm lint:types` (`TD-16`).
- **R15 Small items (done).** Fonts bundled locally (`TD-02`), the 60-second quote rotation kept (`TD-05`), the fixture renamed (`TD-06`), the password toggle closed as already fixed (`TD-15`), and a schema mismatch shown as an unexpected response (`TD-WEB-016`). `TD-LIB-003` is deferred to the first feature that holds an RCON session open (player list, chat, kick).

## 5. Decisions needed before a wave starts

| Before | Question                                                                                                                                              |
| :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1     | None. The first item is decided.                                                                                                                      |
| R2     | Remove the header search box now (recommended) or build search? Global search is an open question in the [design system](../design/design-system.md). |
| R4     | Confirm the explicit sync step for the config file (recommended), instead of syncing on every read.                                                   |
| R7     | Decided 2026-11-25: R7 is delivered with R1 as [identity and first-run setup](../product/identity-and-first-run.md).                                  |
| R15    | Decided 2026-12-08: bundle the fonts locally (`TD-02`), keep the 60-second rotation (`TD-05`), defer `TD-LIB-003` to the first RCON session feature.  |
| R11    | Which events belong in the bell (the list is open in `TD-08`).                                                                                        |

## 6. How a package runs

- **Branch:** `bugfix/<name>` for R2 to R5, `cr/<name>` for the others, created from `master`.
- **Commits:** one per finding or small group, each building and passing its tests, after the product owner approves the change.
- **Flow:** the sdlc lanes from [CLAUDE.md](../../CLAUDE.md). A bugfix starts with a failing test. Packages that need new design (R7, R10) get requirements written and approved first.
- **Done:** tests passing with the coverage in [testing](testing.md), `pnpm typecheck`, `pnpm lint` and `pnpm format:check` passing, manual testing in the running app for visible changes, and the register updated (each finding gets its status).

## 7. Suggested start

Done. The packages ran in the order R1, R2 to R6, R9, R8, R10 to R15.

## 8. What is left

Nothing in this list is a package yet. Each item needs the product owner's choice before work starts.

| Item                                  | What                                                                | Next step                                                              |
| :------------------------------------ | :------------------------------------------------------------------ | :--------------------------------------------------------------------- |
| `TD-LIB-003`                          | The RCON client sends no acknowledgement and no keep-alive          | Built with the player list; test on a real server                      |
| `TD-17`                               | The kit tests run in child processes                                | When the lint spec crash is gone, or the spec moves to its own project |
| Operators page (from R7)              | Create, disable and delete admins, reset passwords, revoke sessions | A new backlog item, not written yet                                    |
| Root password reset command (from R7) | A host command for a lost root password                             | Belongs to the appliance epic `DSM-00144`                              |
