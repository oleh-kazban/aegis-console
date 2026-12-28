# Git and Releases

|              |                                                  |
| :----------- | :----------------------------------------------- |
| **Status**   | Implemented                                      |
| **Verified** | Against commit `49b09cc` and `.github/workflows` |
| **Audience** | Maintainers and AI agents                        |

## 1. Branches

- Work happens on `feature/<kebab-name>`, `bugfix/<kebab-name>` or `cr/<kebab-name>` (`cr` is a change request: a refactor, a documentation change or another change that is neither a feature nor a bug fix).
- The repository ruleset on GitHub must allow all three prefixes.
- Create the branch before committing. Do not commit on `master`.

## 2. Commits

- Conventional Commit subjects with the backlog item id when there is one: `fix(web): keep focus on Cancel (DSM-00349)`.
- Commits are granular: one logical change each, so that every commit builds, passes its tests and can be reviewed or reverted alone. Split a task into several commits instead of one large one.
- The author is the maintainer. Commits carry no `Co-Authored-By` trailer and no tool attribution, whether a human or an AI agent prepared them.
- Commit only after the change is reviewed and approved.
- Never commit `.agents/`, `.archive/`, `.env*` (except `.env.example`) or `manager-data/`.

## 3. Hooks

| Hook         | Runs                                                               |
| :----------- | :----------------------------------------------------------------- |
| `pre-commit` | `lint-staged`: ESLint (zero warnings) and Prettier on staged files |
| `pre-push`   | `pnpm check:cycles`                                                |

Do not skip hooks. Fix the cause when a hook fails.

## 4. Pull requests

The maintainer opens and merges pull requests, with "Squash and merge". The title is a Conventional Commit subject, such as `feat(web): add operator accounts`: it becomes the commit on `master` and decides the next version. The `PR Title` workflow checks it.

The body follows the template in `.github/pull_request_template.md` and these sections, filled with results that were actually run:

1. Architectural intent and overview
2. Key changes by package
3. Safety, contracts and boundary compliance
4. Testing and verification
5. Breaking changes and migrations

## 5. Continuous integration

| Workflow                | Trigger                    | Purpose                                                                                                    |
| :---------------------- | :------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `ci.yaml`               | push, pull request         | Four parallel jobs: format, cycles, lint and typecheck; web and UI tests; server and database tests; build |
| `pr-validation.yaml`    | pull request               | The same four jobs as `ci.yaml`, run on affected projects only (`nx affected`)                             |
| `sonar.yaml`            | push, pull request         | SonarQube Cloud analysis and quality gate (coverage and duplication)                                       |
| `pr-title.yaml`         | pull request               | Checks that the title is a Conventional Commit subject                                                     |
| `release-please.yaml`   | push to `master`           | Keeps the release pull request open (see "Versions and releases")                                          |
| `package.yaml`          | push, pull request         | Builds and smoke-tests the Windows and Linux packages. Uploads nothing                                     |
| `codeql.yaml`           | push, pull request, weekly | CodeQL security analysis                                                                                   |
| `deploy-storybook.yaml` | push to `master`           | Publishes Storybook to GitHub Pages                                                                        |
| `auto-pr-summary.yaml`  | pull request               | Generates a pull request summary                                                                           |

The shared setup lives in `.github/actions/setup-workspace` (Node and pnpm).

## 6. Backlog and release history

- The product backlog is [`docs/product/backlog.md`](../product/backlog.md). Each item has an id (`DSM-00xxx`), type, priority and status.
- `history.md` at the repository root is generated from the items marked `DONE`. Run `pnpm docs:sync`. Never edit `history.md` by hand. Keep unrelated formatting changes out of item commits.
- `pnpm docs:sync` also copies `faq.md` and `history.md` into the web app, where the help modal shows them. Translated FAQ copies live next to `faq.md` as `faq.<locale>.md` (for example `faq.uk-UA.md`) and are copied to `<locale>/faq.md`. Change a translated copy in the same commit as `faq.md`.

## 7. Versions and releases

[release-please](https://github.com/googleapis/release-please) sets the version. The repository has one version, in the root `package.json`; the web app shows it, and `GET /api/v1/health` returns it.

- After a merge with a `feat`, `fix`, `perf` or `revert` title, or a breaking change, it opens or updates a release pull request with the next version and the release notes.
- Merging that pull request updates `package.json`, creates the tag `vX.Y.Z` and publishes the GitHub release. Nothing is released until then.
- Before 1.0.0, `fix` raises the last number, and `feat` or a breaking change raises the middle one. Release 1.0.0 is set by hand: add `Release-As: 1.0.0` as the last line of a squash commit body.
- There is no `CHANGELOG.md`. The GitHub releases list the changes of each version, and `history.md` stays the backlog history.
- Do not edit `.release-please-manifest.json` or the version in `package.json` by hand.

Repository setup, once:

1. Create a fine-grained personal access token for this repository only, with read and write access to **Contents**, **Issues** and **Pull requests**.
2. Create a GitHub environment named `release`, limit its deployment branches to `master`, and save the token in it as the secret `RELEASE_PLEASE_TOKEN`. Renew the token before it expires, or the release workflow fails.
3. Allow only squash merging, and set the default squash commit title to the pull request title. With a merge commit, release-please reads the branch commits instead of the title.
4. Add `Conventional PR Title` to the required status checks of `master`.

## 8. Dependencies

- All versions are pinned exactly in `package.json` (no `^` or `~`).
- `pnpm-workspace.yaml` overrides a transitive `undici` to a patched version.
- Server runtime packages take their version from the `catalog` of `pnpm-workspace.yaml`, which the root `package.json` and `apps/server/package.json` share. A new server dependency goes into both.
- The release package runs no install script. `better-sqlite3` and `node-pty` must keep shipping their prebuilt binaries: the package build checks for them.
- The Node.js of the release packages is pinned in `scripts/node-runtime.json`, and Dependabot does not update it. To bump it, take the newest release of the major in `.nvmrc`, copy the `win-x64.zip` and `linux-x64.tar.xz` hashes from `https://nodejs.org/dist/v<version>/SHASUMS256.txt`, and check `SHASUMS256.txt.asc` against the [Node.js release keys](https://github.com/nodejs/release-keys).
- A release package lists its third-party software in `THIRD-PARTY-NOTICES.txt`. The build fails when a component ships no license file (`No license text for: ...`). Copy the text from the component's upstream project into `scripts/licenses/<name>.txt` (scoped: `@scope__name.txt`).
- Keep `BUILD_EMITTED` (`scripts/notices.ts`) current: it lists packages whose code or CSS the web and server builds emit without a module id. Keep `scripts/licenses/` current too, and check the embedded list (winpty, ConPTY, SQLite) when a native dependency changes.
- Dependabot opens updates. Check each one against Nx, the type checker and the native `better-sqlite3` build before merging.
- Holds recorded on 2026-11-10 (re-verify before changing):
  - `typescript` stays on 5.9.x. TypeScript 7 removed the JavaScript compiler API that Nx project-graph creation uses and conflicts with the `typescript-eslint` peer range.
  - `@types/dompurify` stays on 3.0.5. Later releases are deprecated stubs, because `dompurify` ships its own types.
