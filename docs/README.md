# Aegis documentation

Internal working documentation for maintainers and AI agents. It is not user documentation. Operators read the [FAQ](../faq.md) and the [README](../README.md).

Every document starts with a status block. Documents describe what the code does today, and mark anything else as _planned_ or _undecided_. When code and a document disagree, find out which one is wrong. If the code deviates from a product decision, the document states the decision and the deviation goes into the [tech debt register](tech-debt.md). If the document is wrong, fix the document in the same change.

## Product

| Document                                                          | Content                                                                              |
| :---------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| [Vision and scope](product/vision-and-scope.md)                   | Purpose, pillars, users, scope, open questions                                       |
| [Feature map](product/feature-map.md)                             | What is built, partial, placeholder or planned                                       |
| [Backlog](product/backlog.md)                                     | Product backlog items (source of `history.md`)                                       |
| [Release 1.0](product/release-1.0.md)                             | What the first production release contains, and in which order                       |
| [Modularity](product/modularity.md)                               | Core and modules: mechanism and UI built, no feature moved into a module             |
| [Community edition](product/community-edition.md)                 | What this repository keeps and what moves to private modules (accepted, not built)   |
| [Open questions](product/open-questions.md)                       | Questions that wait for a product decision                                           |
| [Identity and first-run setup](product/identity-and-first-run.md) | Requirements: secrets, roles, setup account (draft)                                  |
| [Session handling](product/session-handling.md)                   | Requirements: sign-out, refresh tokens, event streams, client address (draft)        |
| [Sign-in protection](product/sign-in-protection.md)               | Requirements: equal work, repeated failures, unique email, change-password limit     |
| [Steam login handling](product/steam-login-handling.md)           | Requirements: Steam password through standard input, session folder, failure reasons |

## Architecture

| Document                                                       | Content                                           |
| :------------------------------------------------------------- | :------------------------------------------------ |
| [Overview](architecture/overview.md)                           | Stack, repository layout, runtime, decisions      |
| [Backend](architecture/backend.md)                             | Daemon, API, errors, realtime, services           |
| [Frontend](architecture/frontend.md)                           | Providers, routing, state, realtime, forms        |
| [Appliance and updater](architecture/appliance-and-updater.md) | Packaging, services, updater, backups (planned)   |
| [Steam](architecture/steam.md)                                 | Steam settings, SteamCMD sign-in, Workshop API    |
| [DayZ domain](architecture/dayz-domain.md)                     | Config, launch command, mods, BattlEye and RCON   |
| [Player identity](architecture/player-identity.md)             | Steam64 and DayZ IDs of players: source and rules |
| [Persistence](architecture/persistence.md)                     | SQLite schema, migrations, secrets, backups       |
| [Telemetry sampling](architecture/telemetry.md)                | How CPU, memory and disk are read, and the cost   |

## Engineering

| Document                                            | Content                                                              |
| :-------------------------------------------------- | :------------------------------------------------------------------- |
| [Getting started](engineering/getting-started.md)   | Setup, configuration, commands                                       |
| [Conventions](engineering/conventions.md)           | Architecture rules, TypeScript, React, user feedback contract, forms |
| [Testing](engineering/testing.md)                   | Strategy, coverage policy, live verification                         |
| [Git and releases](engineering/git-and-releases.md) | Branches, commits, CI, backlog, dependencies                         |
| [Tech debt register](tech-debt.md)                  | Audit findings with evidence and decisions                           |
| [Full test pass plan](engineering/test-plan.md)     | Isolated setup, feature, visual, monkey and concurrency checks       |
| [Fix roadmap](engineering/fix-roadmap.md)           | One ordered list of fix packages across all areas                    |
| [UI kit fix plan](engineering/ui-kit-fix-plan.md)   | Ordered work packages for the UI kit findings                        |

## Design

| Document                                 | Content                                    |
| :--------------------------------------- | :----------------------------------------- |
| [Design system](design/design-system.md) | Themes, tokens, typography, layout, motion |

## Where other things live

| Topic              | Location                                                     |
| :----------------- | :----------------------------------------------------------- |
| Release history    | [`history.md`](../history.md), generated by `pnpm docs:sync` |
| Operator FAQ       | [`faq.md`](../faq.md)                                        |
| UI components      | Storybook (`pnpm storybook`)                                 |
| Agent instructions | `CLAUDE.md` (single entry point)                             |
