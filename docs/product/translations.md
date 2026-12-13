# Translations

Status: Approved.

Scope: package R13 of the [fix roadmap](../engineering/fix-roadmap.md), which is package 9 of the [UI kit fix plan](../engineering/ui-kit-fix-plan.md). Backlog epic `DSM-00111` (`DSM-00322` to `DSM-00326`). Findings from the tech debt register: the remaining part of `TD-UI-072` (translations and plural-aware messages) and the code editor phrases from `TD-UI-060`. Polish, German, Italian and French (`DSM-00327`) are a later package. Lint rules stay in R14.

## 1. Decisions

| Id  | Decision                                                                                                                                                                                                                                                                                                                                                                                 |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Two languages in this package: English (`en-US`) and Ukrainian (`uk-UA`). Polish, German, Italian and French follow in a later package that only adds dictionaries.                                                                                                                                                                                                                      |
| D2  | The interface language is saved in the operator profile, next to the time zone and time format, so it follows the operator to any browser. The browser also keeps a copy, so the sign-in and setup screens show the last language before sign-in.                                                                                                                                        |
| D3  | Until an operator picks a language, the interface uses the browser language when it is a supported one, else English. This replaces the "no auto-detection" line of `DSM-00325`.                                                                                                                                                                                                         |
| D4  | The Ukrainian text is machine-translated. The product owner checks it on the running app before part C merges.                                                                                                                                                                                                                                                                           |
| D5  | Not translated: DayZ log lines, server and RCON output, file contents, mod names, and the free-text `apiMessage` the server sends for a few storage and SteamCMD errors. Known error codes are translated on the web side as today.                                                                                                                                                      |
| D6  | Three branches, in order, each merged before the next starts: `cr/i18n-foundation` (part A), `cr/i18n-app-strings` (part B), `cr/i18n-ukrainian` (part C).                                                                                                                                                                                                                               |
| D7  | One dictionary per language holds both the app and the kit strings. The kit keeps its English defaults and stays usable without i18next; the web app feeds the kit messages from the dictionary through `UiMessagesProvider`.                                                                                                                                                            |
| D8  | Part B changes English only where a count or a message was wrong: "(s)" forms become real singular and plural forms ("1 mod", "2 mods", "1 column hidden"), raw status and role codes show their labels, and an over-long server name says "Server name must not exceed 64 characters." instead of Zod's default text.                                                                   |
| D9  | Config diagnostics from `libs/dayz-config` are translated by their `code`, with the English message as the fallback. They are Aegis's own checks, not file contents (D5).                                                                                                                                                                                                                |
| D10 | Part C renames the old product names "DSM" and "DayZ Server Manager" to "Aegis" in every visible English text: the dictionary, the page title, server messages, the start-up log line and the release history header. Environment variables (`DSM_*`), storage keys (`dsm_*`) and backlog ids (`DSM-…`) keep their names, because changing them would break existing installs and links. |

## 2. Requirements

### Part A: language setting and wiring

- R-LNG-1 (`DSM-00324`): a migration adds a nullable `locale` column to the users table. The profile contract exposes `locale` (`'en-US' | 'uk-UA' | null`) on read and accepts it on update. Older clients that omit it keep working.
- R-LNG-2: the language in use is, in order: the profile `locale`, the browser copy, the browser language (`navigator.languages`, matched by language part, so `uk` gives `uk-UA`), English.
- R-LNG-3 (`DSM-00325`): Personal Settings has a language control with the language names in their own language ("English", "Українська"). Saving switches the interface without a reload, updates the browser copy, and shows the green success toast. A failure shows the red toast and keeps the old language.
- R-LNG-4: sign-in applies the profile language. Sign-out keeps the browser copy.
- R-LNG-5: the document `lang` attribute follows the language in use.
- R-LNG-6: the web app passes the kit messages from the dictionary to `UiMessagesProvider`, so a language switch also changes the kit text (loader, table, pagination, toasts, file uploader and the rest of `UiMessages`).
- R-LNG-7: dates, times and numbers use the language in use through `Intl` (with the operator's time zone and time format as today). `DatePicker` receives the matching calendar locale and week start.
- R-LNG-8: the code editor search panel labels and the CodeMirror built-in phrases come from the dictionary.

### Part B: app strings into the dictionary (`DSM-00322`, `DSM-00326`)

- R-STR-1: every user-facing string in `apps/web` goes through the dictionary: page titles, navigation, breadcrumbs, buttons, form labels and hints, inline validation, empty states, modal text, toasts, `aria-label` and `title` text. No visible change in English.
- R-STR-2: counts use plural-aware keys (i18next `_one`, `_few`, `_many`, `_other`), so Ukrainian gets correct forms. This includes `table.columnMoved` and the kit messages that take a count.
- R-STR-3: keys are typed, so a missing or misspelled key fails `pnpm typecheck`.
- R-STR-4: client-side Zod messages shown inline (setup, password, profile forms) come from the dictionary.

### Part C: Ukrainian

- R-UK-1 (`DSM-00323`): a `uk-UA` dictionary covers every key of `en-US`, app and kit. A test fails when a key is missing or extra, and when a plural key lacks a form Ukrainian needs.
- R-UK-2: no Ukrainian text overflows a 36 px control, a table header, the side menu or a modal footer at the supported widths (checked in the running app).
- R-UK-3: the product owner reviews the Ukrainian text on the running app (D4).

## 3. Acceptance

- English screens look and read the same as before, except the new language control.
- Switching to Ukrainian in Personal Settings changes every screen and kit control without a reload, and the choice survives sign-out, sign-in and another browser.
- A new browser with a Ukrainian browser language shows the sign-in screen in Ukrainian.
- Tests cover the language order (R-LNG-2), the save flow with both toasts, the dictionary completeness and the plural forms. Coverage rules from [testing](../engineering/testing.md) hold.

## 4. Out of scope

- Polish, German, Italian and French dictionaries (later package, `DSM-00327`).
- Translating server-side text, logs and game files (D5). The in-game stop and restart warnings follow the server's player message language (`DSM-00364`), not the operator's; the dialog shows the first one as the input placeholder.
- Right-to-left layout.
- Lint rules against hard-coded strings (R14).

## 5. Ukrainian style and terms

Style:

- Buttons and menu items use the infinitive: "Зберегти", "Скасувати", "Видалити".
- Messages address the operator with a lowercase formal "ви": "Ви можете…" only at the start of a sentence.
- Typography: the apostrophe is `’` (U+2019, "зв’язок"), quotes are «…», the ellipsis is `…`, a range uses an en dash without spaces ("1024–65535"). A dash inside a sentence is a spaced en dash ("Сервер активний – конфігурацію заблоковано"). "e.g." is «напр.» without a comma.
- Product and protocol names stay in Latin script: Aegis, DayZ, Steam, Steam Workshop, SteamCMD, RCON, BattlEye, Discord. File names, flags and code stay as they are.
- Keep sentences short; prefer the shorter word when a label must fit a 36 px control.

Terms:

| English                            | Ukrainian                            |
| :--------------------------------- | :----------------------------------- |
| server                             | сервер                               |
| mod / mods                         | мод / моди                           |
| Workshop mod                       | мод зі Steam Workshop                |
| dashboard                          | Панель керування                     |
| settings                           | налаштування                         |
| maintenance                        | обслуговування                       |
| launch options / parameters        | параметри запуску                    |
| start / stop / restart             | запустити / зупинити / перезапустити |
| force stop                         | примусово зупинити                   |
| running / stopped                  | працює / зупинено                    |
| starting / stopping                | запускається / зупиняється           |
| save / cancel / close              | зберегти / скасувати / закрити       |
| discard (changes)                  | відкинути (зміни)                    |
| delete / remove                    | видалити / прибрати                  |
| sign in / sign out                 | увійти / вийти                       |
| session                            | сеанс                                |
| password                           | пароль                               |
| profile                            | профіль                              |
| operator                           | оператор                             |
| theme / light / dark               | тема / світла / темна                |
| notification                       | сповіщення                           |
| error / warning                    | помилка / попередження               |
| path / folder / file               | шлях / тека / файл                   |
| port                               | порт                                 |
| installation                       | встановлення                         |
| update (noun) / check for updates  | оновлення / перевірити оновлення     |
| revision (config)                  | версія                               |
| diagnostics                        | діагностика                          |
| role: root / administrator / setup | root / адміністратор / налаштування  |
