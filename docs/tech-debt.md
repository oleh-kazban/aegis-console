# Tech Debt Register

|              |                                                                                                             |
| :----------- | :---------------------------------------------------------------------------------------------------------- |
| **Status**   | Living document. The first audit pass is complete for the UI kit, the server, the web app and the libraries |
| **Verified** | Findings were checked against commit `cc0b1dd` unless an entry says otherwise                               |
| **Audience** | Maintainers and AI agents                                                                                   |

Each finding has evidence, an impact and the smallest correction. Findings are collected first and fixed one by one afterwards, in the order the product owner picks. An entry marked **Decision** needs a product or architecture decision before work starts.

| Priority     | Meaning                                                             |
| :----------- | :------------------------------------------------------------------ |
| **Critical** | A serious functional, accessibility or security defect              |
| **High**     | A significant inconsistency, or a defect that blocks other work     |
| **Medium**   | A maintainability, documentation, testing or interaction deficiency |
| **Low**      | A minor improvement with limited impact                             |

Entries that are verified defects are separated from suspected risks. A suspected risk says what check would confirm it.

## 1. UI kit (`libs/ui`)

The audit follows one process per component: investigate (implementation, API, tokens, stories, usage, tests), evaluate, report, then fix after agreement. The criteria are responsibility, public API, design-system consistency, behavior, accessibility, Storybook and tests, and maintainability.

### Audit progress

| Component                                           | Status                                                                                                          |
| :-------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| Button                                              | Audited. Findings TD-UI-001 to TD-UI-009 (TD-UI-001 and TD-UI-002 resolved)                                     |
| Cross-cutting scan                                  | Done. Findings TD-UI-010 to TD-UI-012, TD-UI-014, TD-UI-018 to TD-UI-022                                        |
| Input, PasswordInput                                | Audited. Findings TD-UI-013, TD-UI-015 to TD-UI-017                                                             |
| Select, Checkbox, Toggle                            | Audited. Findings TD-UI-024 to TD-UI-027                                                                        |
| Autosuggest, DatePicker, TagInput, TagSelect        | Audited from the source and checked in Storybook. Findings TD-UI-023, TD-UI-028 to TD-UI-033                    |
| Card, KpiCard, Tag, StatusTag, Notice, EmptyState   | Audited from the source and checked in Storybook. Findings TD-UI-034 to TD-UI-041                               |
| Confirmation, Tooltip, Toast, menus, `usePopup`     | Audited from the source and checked in Storybook. Findings TD-UI-042 to TD-UI-048                               |
| Table, TableColumnVisibility, TableBulkActions      | Audited from the source and checked in Storybook. Findings TD-UI-049 to TD-UI-054                               |
| Tabs                                                | Audited from the source and checked in Storybook. Findings TD-UI-055 to TD-UI-058                               |
| CodeEditor, CodeDiffView                            | Audited from the source and checked in Storybook. Findings TD-UI-059 to TD-UI-062                               |
| LogViewer                                           | Audited from the source and checked in Storybook. Findings TD-UI-063 to TD-UI-065                               |
| Breadcrumbs                                         | Audited from the source and checked in Storybook. Finding TD-UI-066                                             |
| FileUploader                                        | Audited from the source and checked in Storybook. Findings TD-UI-067 and TD-UI-068                              |
| HeroBanner                                          | Audited from the source and checked in Storybook. Finding TD-UI-069 (colors: TD-UI-010)                         |
| Loader                                              | Audited from the source and checked in Storybook. Finding TD-UI-070                                             |
| Pagination                                          | Audited from the source and checked in Storybook. Findings TD-UI-071 and TD-UI-072 (kit strings, cross-cutting) |
| ProgressBar                                         | Audited from the source and checked in Storybook. Finding TD-UI-073                                             |
| Skeleton, hooks `useSortableList` and `useDebounce` | Audited. Findings TD-UI-074 and TD-UI-075                                                                       |
| Remaining                                           | None. The component audit is complete                                                                           |

The cross-cutting scan covered every component for deprecated React APIs, hardcoded colors, off-standard control heights, `size` props, `containerClassName` and missing tests or stories. It found no deprecated APIs (`forwardRef`, `MutableRefObject`), and every component directory has tests and stories.

### Findings

#### TD-UI-001 · Storybook renders no stories when `NX_WORKSPACE_ROOT_PATH` has a lowercase drive (resolved) · Low

- **Where:** the environment of the shell that starts Nx, not the repository.
- **Problem:** with `NX_WORKSPACE_ROOT_PATH=d:\...` (lowercase drive), `pnpm storybook` and `pnpm nx run ui:build-storybook` produce a build in which every story fails with `importers[path] is not a function`.
- **Cause:** Nx reads `NX_WORKSPACE_ROOT_PATH` before the real working directory (`node_modules/nx/dist/src/utils/workspace-root.js:17-18`) and gives Storybook a lowercase-drive cwd. Storybook's bundled path library treats `D:` and `d:` as different drives, so the story keys come out as `./D:/...` while `index.json` has `./libs/...` (`@storybook/builder-vite` `generateImportFnScriptCode`).
- **Evidence:** seven combinations of shell cwd, variable and Nx daemon were run. Only the lowercase variable made a build fail. With `NX_WORKSPACE_ROOT_PATH='D:\...'` the Button story renders with no console errors.
- **Resolved.** `libs/ui/.storybook/main.ts` capitalizes the drive letter of the working directory before Storybook reads it. Checked 2026-12-10 with the lowercase variable: all 35 story files get correct keys and the Button story renders.

#### TD-UI-002 · Button: loading state (resolved) · Low

- **Code:** `Button` set `disabled` while `isLoading`. A browser drops keyboard focus from a button that becomes disabled, and does not give it back, so a keyboard user lost their place after every async action.
- **Decision (product owner):** a loading button shows a spinner and cannot be activated. Changed 2026-12-10: it also keeps focus.
- **Resolved.** While `isLoading`, `Button` sets `aria-disabled` and `aria-busy` instead of `disabled`, even if the caller also passes `disabled`, and ignores clicks, which also blocks form submission by click or Enter. It looks the same.

#### TD-UI-003 · Button: width changes when loading starts without an icon (resolved) · Medium

- **Problem:** the spinner replaces `leftIcon` only. With no left icon it is added, widening the button.
- **Evidence:** measured in the browser. A button with no icon grows from 121.3 px to 145.3 px (+24 px) when loading starts. A button with an icon keeps its width (105.2 px), because the spinner replaces the icon. `rightIcon` still disappears while loading.
- **Recommendation:** reserve a fixed slot for the spinner, or keep the width stable while loading.
- **Decision:** no.
- **Resolved (UI foundations, part B).** While loading, the label and icons stay in the DOM faded out (`opacity-0`) and one centered spinner is overlaid, so the width never changes.

#### TD-UI-004 · Button tests check class names, not behavior (resolved) · Medium

- **Evidence:** six of ten tests in `Button.test.tsx` assert that `className` contains token strings. No test covers keyboard activation (Enter and Space), the `aria-disabled` path used by `SaveButton`, or the `text` variant ignoring icon-only.
- **Impact:** the tests pass when the visuals break and miss real regressions. This breaks the [testing rules](engineering/testing.md#4-what-a-good-test-looks-like).
- **Recommendation:** rewrite around behavior: click, keyboard, loading and disabled states, accessible names.
- **Decision:** no.
- **Resolved (UI foundations, part B).** `Button.test.tsx` covers click, Enter and Space, loading, disabled, the `aria-disabled` path and accessible names.

#### TD-UI-005 · Button: icon-only API (resolved) · Medium

- **Decision (product owner):** the kit keeps an icon-only button.
- **Evidence:** all 11 usages of `isIconOnly` are on self-closing buttons that have an icon, so auto-detection (no children plus an icon) already produces the same result. Ten of the eleven are `ghost`; no `secondary` or `primary` icon-only button exists. All 12 icon-only buttons have an accessible name, but nothing in the types enforces it.
- **Problem:** the explicit prop is redundant, and an icon-only button without `aria-label` is allowed by the types.
- **Recommendation:** remove `isIconOnly` and make icon-only a typed form: an icon plus a required `aria-label` and no children, so the accessible name is enforced at compile time.
- **Decision (product owner):** approved as recommended.
- **Resolved (UI foundations, part B).** `Button` is a discriminated union: `icon` plus a required `aria-label`, or labelled with optional `leftIcon` and `rightIcon`. `isIconOnly` is removed and all call sites are migrated.

#### TD-UI-006 · Button: element-form icons are speculative (resolved) · Medium

- **Evidence:** `ButtonIcon` accepts a Lucide component, any component, or a React element, and `renderIcon` has a `cloneElement` branch for elements. No production call site passes an element. Only one test does.
- **Recommendation:** accept components only and delete the branch.
- **Decision (product owner):** approved as recommended.
- **Resolved (UI foundations, part B).** `ButtonIcon` accepts components only and the `cloneElement` branch is deleted.

#### TD-UI-007 · Button: `text` and `ghost` need defined roles (resolved) · Low

- **Decision (product owner):** the kit keeps a text-only variant.
- **Evidence:** `ghost` has 23 usages (11 icon-only, 12 labelled: Cancel, Back, dialog actions). `text` has one (`ModsView`, "Reset to Load Order"). They differ in more than color:

|            | `ghost`                  | `text`               |
| :--------- | :----------------------- | :------------------- |
| Size       | 36 px high, `px-3.5`     | `h-auto`, no padding |
| Color      | muted (`text-secondary`) | brand (`primary`)    |
| Hover      | surface background       | underline            |
| Focus ring | `ring-2` with offset     | `ring-1`, no offset  |

- **Fit:** they are not redundant. `ghost` is a padded low-emphasis action for toolbars and dialog footers, and the icon-only form. `text` is an inline action that must not add height, for example inside a line of text. It is also the more prominent of the two, which reverses the usual emphasis order.
- **Problems:** the focus ring differs. With no padding the hit area is about 16 px high, which is below the WCAG 2.2 target size minimum (24 px) unless it counts as an inline target. A `text` button that navigates should be a link, not a button.
- **Recommendation:** keep both and write down the rule: `ghost` for low-emphasis actions, `text` for inline actions only. Give `text` the same focus ring as the others and a minimum hit area that does not change line height. Use a link for navigation.
- **Decision:** yes, to confirm the roles.
- **Resolved (UI foundations, part B).** The roles are in the `ButtonVariant` JSDoc. `text` has the standard focus ring and `h-auto`, and a 24 px hit area from an `after:absolute after:-inset-1` pseudo-element, so it adds no height. "Reset to default" (column picker) and "Clear selection" (bulk actions) are now `text` actions in the primary color; they were muted text.

#### TD-UI-008 · Button stories do not match the API (resolved) · Low

- **Evidence:** the controls for `leftIcon`, `rightIcon` and `isIconOnly` are not wired. `WorkbenchToolbarShowcase` and `TableActionsShowcase` are application compositions, not parts of the Button contract. Storybook renders correctly once the environment is fixed, so this can be checked directly.
- **Recommendation:** wire the controls and move the showcases out of the Button stories.
- **Decision:** no.
- **Resolved (UI foundations, part B).** The controls are wired and the two showcases moved to `libs/ui/src/button/Showcases.stories.tsx`.

#### TD-UI-009 · Button: small cleanups (resolved) · Low

- **Evidence:** `font-medium` is duplicated in the `text` variant. `aria-busy="false"` is always rendered. The `className` passed by `TableColumnVisibility` repeats what Button already applies.
- **Recommendation:** remove the duplicates.
- **Decision:** no.
- **Resolved (UI foundations, part B).** The duplicate `font-medium`, the always-rendered `aria-busy` and the repeated `className` in `TableColumnVisibility` are removed.

#### TD-UI-010 · `HeroBanner` hardcodes colors (resolved) · Medium

- **Evidence:** `HeroBanner.tsx:146` defines a gradient with `rgba(...)` values. Nine class names use `bg-white/10`, `text-white` and `border-white/...`.
- **Impact:** these ignore the theme tokens. The banner sits on an image, so a fixed light-on-dark treatment may be intended.
- **Recommendation:** define overlay tokens (for example `--color-overlay`, `--color-on-image`) in `themes.css`, or document the exception. No page uses `HeroBanner` today.
- **Decision:** yes.
- **Resolved (UI foundations, part A).** HeroBanner uses `--color-on-image`, `--color-on-image-surface` and `--color-hero-*` tokens. It stays dark in every theme, documented in the design system.

#### TD-UI-011 · Raw `black` and `white` classes outside tokens (resolved) · Low

- **Evidence:** `Confirmation.tsx:43` and `KeywordConfirmation.tsx:66` use `bg-black/50` for the scrim. `Toggle.tsx:143` uses `bg-white` for the knob. The app sidebar scrim uses `bg-black/60` as well.
- **Recommendation:** add a scrim token and a toggle-knob token, then use them everywhere.
- **Decision:** yes, to approve new tokens.
- **Resolved (UI foundations, part A).** `--color-scrim` and `--color-toggle-knob` replace `bg-black` and `bg-white` in Confirmation, KeywordConfirmation, Toggle and the sidebar scrim.

#### TD-UI-012 · Segmented `Tabs` are 32 px high (resolved) · Low

- **Evidence:** `Tabs.tsx:110` uses `h-8` for the `segmented` variant. The standard for interactive controls is 36 px (`h-9`). One call site uses the variant.
- **Recommendation:** use `h-9`, or document tabs as a separate control class.
- **Decision:** yes.
- **Resolved (UI foundations, part A).** Segmented `Tabs` are 36 px high: the whole list, with `h-7.5` triggers inside `p-0.5` and the border.

#### TD-UI-013 · `customClassName` duplicates `containerClassName` (resolved) · Medium

- **Where:** `Input`, `PasswordInput`, `Select`, `Toggle`, `Autosuggest`, `Checkbox`, `DatePicker` and `FileUploader` declare both props, and `Loader` has only `customClassName`. `Select` labels it a "legacy container className alias".
- **Evidence:** `Input.tsx` resolves `containerClassName || customClassName`. No code outside the kit passes `customClassName`. The standard (`containerClassName` on the outermost wrapper) is the documented one.
- **Impact:** two names for one hook, with an unclear winner. It breaks the consistency pillar.
- **Recommendation:** remove `customClassName` everywhere and give `Loader` a `className`. Check each remaining control against the same rule.
- **Decision:** no (it follows the existing standard).
- **Resolved (UI foundations, part C).** `customClassName` is removed from every component. `containerClassName` is the outer wrapper name on the form controls, and `Loader`, `Tag`, `StatusTag`, `ProgressBar`, the toast and both floating menus take `className`.
- **Rule resolved (R14 guardrails).** `pnpm lint` rejects a `customClassName` JSX attribute or props member in `libs/ui` and `apps/web`.

#### TD-UI-014 · Arbitrary font sizes across the kit (resolved) · Medium

- **Evidence:** about 80 hardcoded sizes in kit sources: 46 × `text-[11px]`, 28 × `text-[10px]`, 2 × `text-[9px]`, 2 × `text-[13px]`, plus `text-[27px]` and `text-[32px]`. The scale in the [design system](design/design-system.md) is 12 px (`text-xs`) upward.
- **Impact:** type sizes drift per component, and nothing says which small size is correct for errors, badges or metadata.
- **Decision (product owner):** the design system has no hardcoded values. Named small-text tokens are defined and the literals are replaced.
- **Recommendation:** start from two tokens, `--text-caption` (11 px, for errors, helper text and metadata) and `--text-micro` (10 px, for badges and counters), each with a line height. Map the single `9px` and `13px` uses to the nearest token. The names and values are proposals to confirm when the work starts.
- **Resolved (UI foundations, part A).** `--text-caption`, `--text-micro`, `--text-metric`, `--text-display` and the form tokens replace every `text-[Npx]` in the kit and the sidebar.

#### TD-UI-018 · Hardcoded values beyond colors and font sizes (resolved) · Medium

- **Rule (product owner):** the design system has no hardcoded values. Every color, size, radius, shadow and font size comes from a token.
- **Evidence from the scans so far:** raw `rgba(...)` and `white`/`black` classes (TD-UI-010, TD-UI-011), arbitrary font sizes (TD-UI-014), and fixed dimensions such as the sidebar widths (`w-[228px]`, `w-[260px]`) and hardcoded radii and shadows in individual components. A full inventory of arbitrary Tailwind values (`[...]` classes that are not `var(--...)`) is part of the audit of each component.
- **Recommendation:** list the arbitrary values per component as the audit proceeds, then add tokens for the ones that recur, and review the rest case by case. Consider a lint rule that rejects arbitrary values outside `var(--...)`, once the inventory is down.
- **Decision:** yes, to approve the lint rule when the time comes.
- **Partly resolved (UI foundations, part A).** Colors, font sizes, focus ring, z-index and popup shadows are tokens, and the remaining arbitrary values are listed in the design system inventory.
- **Resolved (R14 guardrails).** `pnpm lint` rejects a Tailwind arbitrary value outside `[var(--...)]` in `libs/ui` and `apps/web` production code (`aegis/no-arbitrary-value`). `text-[11px]` and `text-[10px]` in the app became `text-caption` and `text-micro`, with the token line height (up to 1 px shorter; accepted by the product owner). Values with an exact Tailwind scale class use it (for example `max-w-[1120px]` became `max-w-280`). Every value left has an `eslint-disable-next-line` comment with its reason.

#### TD-UI-015 · `PasswordInput` toggle is a hand-built 20 px button (resolved) · Medium

- **Where:** `libs/ui/src/input/PasswordInput.tsx`.
- **Evidence:** measured in Storybook: the show or hide button is 20 × 20 px, below the WCAG 2.2 target size minimum of 24 px. The spacing exception may not apply, because the input field sits 10 px away. It is a raw `<button>` with its own focus ring (`ring-1`) instead of the kit's icon-only `Button`.
- **Recommendation:** use the kit's icon-only `Button` (ghost) at a compliant size, which also gives it the standard focus ring.
- **Decision:** no.
- **Resolved (UI foundations, part B).** The toggle is an icon-only ghost `Button` with a 24 px minimum target.

#### TD-UI-016 · `PasswordInput` API duplicates `Input` (resolved) · Low

- **Evidence:** `PasswordInputProps` is a hand copy of `InputProps` without `rightAction`. `showToggle` is never passed by any consumer, only by a test.
- **Recommendation:** derive the props from `InputProps`, and remove `showToggle` (the toggle is the point of the component).
- **Decision:** no.

- **Resolved (UI controls, part A).** The props derive from `InputProps` (without `rightAction`), and `showToggle` is removed.

#### TD-UI-017 · `Input` small cleanups (resolved) · Low

- **Evidence:** the input sets both `disabled` and `aria-disabled`, and renders `aria-disabled="false"` when enabled. The ref merge uses a type assertion. The Storybook story text cites a section of the old specification ("§2.2.1") that no longer exists.
- **Recommendation:** drop `aria-disabled`, simplify the ref handling, and remove the reference.
- **Decision:** no.
- **Resolved (UI foundations, part C).** `Input` no longer sets `aria-disabled`, merges refs through `useMergedRef`, and the story title has no section reference.

#### TD-UI-019 · Ref-merge code is copied into 10 components (resolved) · Medium

- **Evidence:** the same "assign a function or object ref" block (`'current' in ref`, often with a type assertion) appears in `DatePicker`, `Input`, `DotsFloatingMenu`, `FloatingMenu`, `NotificationMenu`, `Select` (as `assignRef`), `TableColumnVisibility`, `Tabs`, `TagInput` and `TagSelect`. `Checkbox` has a variant of it.
- **Recommendation:** one tested `useMergedRef` helper in `libs/ui/src/hooks`, used everywhere.
- **Decision:** no.
- **Resolved (UI foundations, part C).** `useMergedRef` replaces all copies, including the `Checkbox` variant and the `Tabs` tab registry.

#### TD-UI-020 · Focus indicators differ across components (resolved) · Medium

- **Evidence:** 29 × `focus-visible:ring-1`, 6 × `focus-visible:ring-2`, 10 × `focus-within:ring-1`, and only three uses of a ring offset. `Button` and `Checkbox` use `ring-2` with an offset. `Toggle`, the clear and show buttons, and most others use a 1 px ring with no offset or `ring-offset-1`.
- **Impact:** keyboard users see a different focus style depending on the control, and the 1 px rings are hard to see on some themes.
- **Recommendation:** define one focus-ring token (width, offset, color) and use it in every component.
- **Decision (product owner):** one focus style everywhere. Proposed: 2 px ring with a 2 px offset, as `Button` has today.
- **Resolved (UI foundations, part A).** One `focus-ring` utility (2 px ring, 2 px offset, brand color) replaces every `ring-1` and `ring-2` focus style in the kit, with `focus-inset-ring` for clipped containers.

#### TD-UI-021 · Small touch and click targets (resolved) · Medium

- **Evidence (from the classes, not measured in a browser except the first):** the `PasswordInput` toggle is 20 × 20 px (measured), the `Select` clear button is about 18 × 18 px (`p-0.5` plus a 14 px icon), the `Toggle` track is 32 × 18 px, and a `Checkbox` is 16 × 16 px (its label enlarges the target when present). WCAG 2.2 sets a 24 px minimum target. The kit has 39 raw `<button>` elements outside `Button`.
- **Recommendation:** use the kit's icon-only `Button` where a control has a button, and give toggles and checkboxes a 24 px minimum target.
- **Decision:** no. It follows TD-UI-005 and TD-UI-015.
- **Resolved (UI foundations, part B).** Icon actions use the icon-only `Button` (at least 24 px), and `Toggle` has `min-h-6 min-w-6` and `Checkbox` has a 24 px label target (`size-6`). Option rows, field triggers, menu items and similar stay raw.

#### TD-UI-022 · Form label and hint typography is inconsistent (resolved) · Medium

- **Evidence:** `Input` and `Select` labels are 12 px, medium weight, main color. `Checkbox` labels are 11 px in the secondary color. `Toggle` labels are 12 px. Error text is 11 px in `Input` and `Checkbox` but 12 px in `Select`. Descriptions are 10 px in `Checkbox` and `Toggle`.
- **Recommendation:** define one form-label style and one form-hint style as tokens (with TD-UI-014) and use them in every field.
- **Decision (product owner):** one style everywhere. Proposed: labels 12 px medium in the main color, hints and errors in the caption token (11 px).
- **Resolved (UI foundations, part A).** `text-form-label` and `text-form-hint` are applied in every field.

#### TD-UI-023 · Four components have no consumers (resolved, kept) · Medium

- **Evidence:** `Autosuggest` (369 lines), `DatePicker` (275), `TagInput` (444) and `TagSelect` (415) are not used by any application code or by any other kit component. No backlog item names them. They carry tests, stories and, for `DatePicker`, the `react-day-picker` dependency. About 1,500 lines of source in total.
- **Impact:** every audit, dependency update and design change has to keep them correct, with no user for them.
- **Recommendation:** keep them if features on the roadmap need them (for example the Types workbench filters or the restart scheduler) and audit them when those features start, or remove them now and restore them from history when needed.
- **Decision (product owner):** keep all four. They are audited in detail and made clean and tidy like the rest of the kit (consumer-free does not mean exempt from the standards).
- **Done (R12 part B).** The four components are kept and were fixed to the kit standard through `TD-UI-030` to `TD-UI-033` ([UI controls and data display](product/ui-controls-and-data-display.md)).
- **Confirmed (product owner, 2026-12-10).** Keep all four. Closed for good.

#### TD-UI-024 · `Select`: unused options and a large file (resolved) · Medium

- **Evidence:** the app uses `Select` 10 times. `clearable`, `renderOption` and `renderValue` are never passed. `helperText` and `leftIcon` are passed once each. `Select.tsx` is 608 lines and holds the popup, the keyboard logic and the option rows. The project convention puts helpers in `*.utils.ts`.
- **Recommendation:** drop the three unused props, or keep them only after a consumer needs them. Move the keyboard and option helpers into `select.utils.ts`.
- **Decision (product owner):** keep `clearable`, `renderOption` and `renderValue`; they will be needed for flexibility. Condition: a kept prop must have a test and a story. `clearable` has both. `renderOption` and `renderValue` have neither today, so they need a story and a test that prove they work. Moving the helpers into `select.utils.ts` still applies.

- **Resolved (UI controls, part A).** The key and option helpers are in `select.utils.ts` and the popup is in `SelectPopup.tsx` (`Select.tsx` is 259 lines). `renderOption` and `renderValue` each have a test and a story.

#### TD-UI-025 · `Select`: robustness (resolved) · Low

- **Evidence:** `aria-controls` points at the listbox id while the listbox is not in the DOM (it renders only when open). `key={String(option.value)}` and the `===` comparison break for object values, but the generic `T` is not restricted to primitives. The popup uses `shadow-lg` and `rounded-xl` instead of the `--shadow-dropdown` and radius tokens (14 other places use the shadow token).
- **Recommendation:** set `aria-controls` only while open, restrict `T` to `string | number`, and use the tokens.
- **Decision:** no.

- **Resolved (UI controls, part A).** `aria-controls` is set only while the popup is open (the `usePopup` hook), `T` is `string | number`, and the popup uses `PopupSurface` tokens.

#### TD-UI-026 · `Checkbox` and `Toggle`: redundant ARIA (resolved) · Low

- **Evidence:** `Checkbox` sets `aria-checked="mixed"` on a native checkbox. `Toggle` sets `aria-checked` on a native checkbox with `role="switch"`. The native `indeterminate` and `checked` states already reach assistive technology, and ARIA in HTML advises against `aria-checked` on `input type=checkbox`. `Checkbox` also focuses itself through an effect instead of the native `autoFocus`.
- **Recommendation:** remove the redundant attributes and keep the tests on the native state.
- **Decision:** no.

- **Resolved (UI controls, part A).** Both components drop `aria-checked`. `Checkbox` used the native `autoFocus`; `TD-UI-076` later removed the prop. Tests check the native state.

#### TD-UI-027 · `Toggle` color variants (resolved) · Low

- **Evidence:** `color` offers `primary`, `success` and `danger`. One call site uses `danger` (the `filePatching` launch option), and none uses `success`. The hover fills reuse the `-border` tokens (`--color-status-success-border`), which are border colors. The knob is `bg-white` (TD-UI-011).
- **Recommendation:** drop `success`, add a proper hover token or a darker `-hover` color, and use a knob token.
- **Decision (product owner):** `color` has two options only, brand (`primary`) and `danger`. Remove `success`.

- **Resolved (UI controls, part A).** `Toggle` `color` is `primary` or `danger`. The danger hover uses the new `--color-status-danger-hover` token (defined in all 12 themes).

> The next six findings come from reading the source of `Autosuggest`, `DatePicker`, `TagInput` and `TagSelect`, then checking the doubtful ones in a Storybook build with Playwright. **Verified** marks a behavior seen in the browser, **Code** a fact read from the source, and **Not verified** an item no story could show.

#### TD-UI-028 · Each form control re-implements the field shell (resolved) · Medium

- **Evidence:** the label block, the error paragraph (`text-[11px] ... leading-tight`), the `containerClassName || customClassName` resolution, the border classes for the error state and the ref merge are copied into `Input`, `Select`, `Autosuggest`, `DatePicker`, `TagInput` and `TagSelect`. `TagInput` and `TagSelect` each define their own `getContainerBorderClasses` or `getTriggerBorderClasses`. `Autosuggest` has a fixed search icon and no `leftIcon`, while `Input` has one.
- **Impact:** every design decision (TD-UI-020, TD-UI-022, TD-UI-014) must be applied six times, and the copies already drift.
- **Recommendation:** one `FormField` wrapper for label, hint and error, one shared control-surface class helper (border, ring, disabled state), and `useMergedRef` (TD-UI-019). This is the structural fix behind most form-related findings.
- **Decision:** no.
- **Resolved (UI foundations, part C).** `FormField` and `controlSurfaceClasses` serve `Input`, `Select`, `Autosuggest`, `DatePicker`, `TagInput`, `TagSelect`, `Checkbox`, `Toggle` and `FileUploader`. `Checkbox` and `Toggle` use the shell for the wrapper and the error only, and `FileUploader` keeps its own helper line (`{id}-helper`, locked by its tests) and its label link guard. The `FileUploader` error no longer has its alert icon.

#### TD-UI-029 · Popup surfaces and option rows differ between controls (resolved) · Medium

- **Evidence:** the dropdown surface is written out in `Select`, `Autosuggest`, `DatePicker`, `TagInput` and `TagSelect`. `Autosuggest` and `DatePicker` use `shadow-[var(--shadow-card)]`, the other three use `shadow-lg`, and a `--shadow-dropdown` token exists. `TagInput` and `TagSelect` animate in (`animate-in fade-in zoom-in-95`), the others do not. `z-50` is a class in some and an inline `zIndex: 50` in others. Option rows are copied four times (`Select`, `Autosuggest`, `TagInput`, `TagSelect`) with different highlight colors: `Autosuggest` highlights in the primary tint, `TagInput` in the subtle surface. `TagSelect` hardcodes a minimum width of 220 px.
- **Recommendation:** a shared `PopupSurface` and `OptionRow` (or tokens plus one class helper) with one shadow, one radius, one motion and one z-index token (TD-UI-018).
- **Decision:** no.
- **Resolved (UI foundations, part C).** `PopupSurface` serves every popup (`Select`, `Autosuggest`, `DatePicker`, `TagInput`, `TagSelect`, `FloatingMenu`, `DotsFloatingMenu`, `NotificationMenu`, `TableColumnVisibility`). `OptionRow` serves `Select`, `Autosuggest`, `TagInput` and `TagSelect`; the menus keep their own row buttons. The highlight is the subtle surface everywhere. The `TagSelect` minimum width of 220 px stays (R12).

#### TD-UI-030 · `TagSelect` accessibility and keyboard (resolved) · High

- **Evidence:**
  - **Verified:** the trigger is a `div` with `role="combobox"` that contains three real buttons in the default story (two tag remove buttons and the clear-all button). Interactive controls nested in a combobox fail the "nested-interactive" accessibility rule.
  - **Verified:** the search field in the popup has no `aria-label` (placeholder only).
  - **Verified:** after opening with Enter, focus stays on the trigger. Tab moves to the clear-all button, then to each tag's remove button, while the popup stays open and focus never enters it. A keyboard user cannot reach the search field, which sits at the end of `body`.
  - **Not verified:** the arrow keys highlight disabled options (`TagInput` skips them). No story has a disabled option. The code shows it.
  - **Code:** the same arrow and escape handling is written twice (`handleTriggerKeyDown` and `handlePopupKeyDown`).
  - The clear-all button is about 18 px square with no focus style (`focus:outline-none`), see TD-UI-021.
- **Recommendation:** make the trigger a button-like element that holds the tags outside the combobox role, move focus to the search field on open and return it on close, label the search field, skip disabled options, and use one key handler.
- **Decision:** no.

- **Resolved (UI controls, part B).** The tag buttons sit outside the combobox element. Focus moves to the search field on open and back to the field on Escape. The search field is named, arrows skip disabled options, and one key handler serves the trigger and the popup.

#### TD-UI-031 · `TagInput` behavior (resolved) · Medium

- **Evidence:**
  - **Verified:** Escape leaves the component in an inconsistent state. The popup becomes invisible (`visibility: hidden`) but its listbox stays in the DOM, so the open state (`showSuggestions`) and the popup state (`usePopup`) disagree. It shows again only after the filter changes.
  - **Verified:** selecting the suggestion "Hunting" (value `hunting`) adds a chip that reads `hunting`, not the label (`TagSelect` shows the label).
  - **Verified:** clicking the empty area inside the field leaves focus on `body`, though the cursor suggests it focuses the input.
  - **Code:** the popup open state lives twice: `usePopup` keeps one and an effect copies `showSuggestions` into it.
  - **Code:** the input disappears when `maxTags` is reached. The label then points at nothing and focus is lost (no story sets `maxTags`).
  - **Code:** there is no `name` prop, so the control cannot take part in a native form (`TagSelect` renders hidden inputs).
  - **Code:** the default `transformTag` is a new function on every render, which defeats the `useCallback` around `commitTag`.
  - **Code:** suggestion rows set `aria-selected` for the highlighted row; in a listbox that attribute means selected, not highlighted (`Autosuggest` does the same).
- **Recommendation:** fix each item with a test. Keep the input (disabled) at the limit, or move focus to the last chip.
- **Decision:** no.

- **Resolved (UI controls, part B).** Escape closes the popup, a chip shows the label, a click on the field focuses the input, the input stays (disabled) at the limit, `name` renders hidden inputs, `transformTag` is stable, and the highlight uses `aria-activedescendant`. The `OptionRow` still renders `aria-selected="false"` on unselected rows.

#### TD-UI-032 · `DatePicker` (resolved) · Medium

- **Evidence:**
  - **Code:** the trigger's `aria-label` replaces its visible `<label>`. The stories pass an `ariaLabel` equal to the label, so they look right (**Verified**: both read "Backup Snapshot Date"). A consumer that omits `ariaLabel` gets the default "Select date", and assistive technology never reads the visible label.
  - **Verified:** the calendar opens with focus on the selected or current day, the weekday header starts on Sunday ("Su") and is English only.
  - A hidden `<input type="date">` with an empty `onChange` exists only to reuse native form validation, and the open handler finds the focus target with `button[tabindex="0"]`, which depends on `react-day-picker` internals.
  - `react-day-picker/style.css` is imported in full and then overridden by `classNames`, inline `--rdp-*` variables and `[&_.rdp-...]` selectors. Sizes (28 px), `text-[10px]` and colors are hardcoded (TD-UI-014, TD-UI-018).
  - Both month buttons repeat the same class string. The clear button is about 22 px with no focus style.
  - The validation messages ("A date is required.") are fixed English strings.
  - The component exposes no locale or week-start option. **Decision (product owner):** locale support is wanted.
- **Recommendation:** name the trigger from the visible label (`aria-labelledby`), drop the duplicated style overrides, and decide on locale support.
- **Decision:** no.

- **Resolved (UI controls, part B).** The trigger is named by the label and the value (`aria-labelledby`). `locale` (`en`, `de`, `uk`), `weekStartsOn`, `requiredMessage` and `rangeMessage` are props. Focus on open uses the selected day. The 28 px day cells and the `text-micro` classes stay (no matching token).

#### TD-UI-033 · `Autosuggest` (resolved) · Low

- **Evidence:**
  - Option rows select on `onMouseDown` and again on `onClick`. **Verified:** a mouse click selects once, because the list unmounts on mouse down and the click never fires. The `onClick` handler serves keyboard and assistive-technology activation, so it stays. Not a defect.
  - Both `disabled` and `aria-disabled` are set (as in TD-UI-017).
  - The clear button has no focus style and an icon-sized target (TD-UI-021).
  - "Searching...", "Clear search" and the default placeholder are fixed English strings.
  - The input uses `focus:ring-1` (TD-UI-020), `text-xs` and `text-[11px]` (TD-UI-014).
- **Recommendation:** apply the shared decisions from TD-UI-020 to TD-UI-022.
- **Decision:** no.

- **Resolved (UI controls, part B).** `loadingText` and `clearLabel` are props, and the highlight no longer uses `aria-selected`. A bare click selects once.

> The next eight findings cover the display components. The labels are the same: **Verified** (seen in Storybook), **Code** (read from the source).

#### TD-UI-034 · Reduced-motion preference is ignored (resolved) · Medium

- **Verified:** with `prefers-reduced-motion: reduce` emulated, `StatusTag` still runs `animate-ping` and the `KpiCard` skeleton still runs `animate-pulse`. Only two custom animations (`animate-bell-ring`, `animate-popup-enter`) have a reduced-motion rule in `keyframes.css`.
- **Code:** the same Tailwind utilities (`animate-spin`, `animate-pulse`, `animate-ping`, `animate-in`) are used by `Button`, `Loader`, `Skeleton`, `ProgressBar`, `NotificationMenu`, `Autosuggest`, `TagInput`, `TagSelect` and `TableColumnVisibility`.
- **Impact:** users who ask the system for less motion still get continuous animation. The design system lists reduced motion as an accessibility rule.
- **Recommendation:** one global `prefers-reduced-motion` rule in the kit styles that disables or shortens animation and transition durations, with a test or story note.
- **Decision:** no.
- **Resolved (UI foundations, part A).** One global `prefers-reduced-motion` rule shortens animations and transitions. The loader spin keeps a slow 1.5 s turn. The loader variants follow R-LOAD-2.

#### TD-UI-035 · Semantic color maps are copied between `Tag`, `StatusTag` and `Notice` (resolved) · Medium

- **Code:** `Tag` and `StatusTag` each hold the same three maps (subtle, solid, outline) over the same six colors, plus identical shape maps and icon renderers (`renderTagIcon`, `renderStatusTagIcon`). `Notice` holds a fourth copy of the subtle map. `Tag` has a `neutral` variant that duplicates `variant="subtle"` with `color="default"`. `Tag` and `StatusTag` both use `customClassName || className`.
- **Impact:** a color change must be made in three files. `StatusTag` is a `Tag` with a dot, so it can be built on `Tag`.
- **Recommendation:** one shared tone map (`tone.utils.ts`) used by all three, `StatusTag` composed from `Tag`, and `neutral` removed.
- **Open question:** `Notice` with `variant="info"` uses the brand color (`--color-primary`), while `Tag` and `StatusTag` use `--color-status-info`. **Decision (product owner):** `info` uses the info token everywhere, for consistency.
- **Resolved (UI foundations, part C).** `tone/tone.utils.ts` is the one tone map. `Tag`, `Notice` and the toast read it, `StatusTag` is composed from `Tag`, the `neutral` variant is removed and `info` uses `--color-status-info` everywhere.

#### TD-UI-036 · `StatusTag` is a live region by default, and `Tag` names a plain `span` (resolved) · Medium

- **Verified:** one `StatusTag` story renders 22 elements with `role="status"`. In a table of servers, every tag becomes a live region, so a screen reader may announce many changes at once.
- **Code:** `Tag` accepts `aria-label` on a `span` with no role. ARIA does not allow a name on a generic element, so assistive technology ignores it.
- **Recommendation:** make `role` opt-in on `StatusTag` (use it for a single indicator that changes while the user watches). Drop `aria-label` from `Tag`, or give the element a role when a name is passed.
- **Decision:** no.
- **Resolved (UI data display, part C).** StatusTag `role` is opt-in and `Tag` no longer takes `aria-label`. Only `ServerLifecycleCard` opts in to `role="status"`.

#### TD-UI-037 · `Notice` ARIA and heading (resolved) · Medium

- **Verified:** the `warning` notice has `role="alert"` and `aria-live="polite"`, which contradict each other (an alert is assertive). `error` is `alert` and `assertive`, `info` is `status` and `polite`.
- **Verified:** the title is always an `h5`. `Card` offers `titleLevel` and `EmptyState` offers `titleAs` for the same purpose, so three components solve the heading level in three ways.
- **Code:** `variant` accepts both `error` and `danger` (an alias). The app passes `error` 9 times and `danger` once, and `ConfigLockBanner` mixes `warning`, `info` and `danger` in one file. The other components use `danger`. The close button is a hardcoded 36 px square with a 1 px focus ring (TD-UI-020).
- **Recommendation:** drop the `aria-live` override and let the role decide (warning becomes `status` unless it blocks work). Use one heading prop name (`titleAs`) with a sensible default in all three components. Settle on `danger` as the only name and migrate the 10 call sites.
- **Resolved (UI foundations, part C).** `Notice` and the toast accept `danger` only (`showToast.error` stays as a helper that makes a danger toast) and the 9 app call sites are migrated. `danger` is `role="alert"`, the other variants are `role="status"`, and no `aria-live` is set on `Notice`. `Notice`, `Card` and `EmptyState` share `titleAs`; `titleLevel` is removed.

#### TD-UI-038 · Test hooks ship in the production DOM (resolved) · Low

- **Verified:** `data-testid="kpi-sparkline"` is present in the rendered `KpiCard`. **Code:** `kpi-skeleton`, `empty-state-icon`, `hero-banner-bg` and `hero-banner-scrim` are the same. The testing rules say to query by role, label and text.
- **Recommendation:** remove the fixed test IDs from the components and let tests query by role or by a passed-in `data-testid`.
- **Resolved (UI foundations, part C).** No kit source sets a fixed `data-testid`. A `data-testid` passed by the caller still lands on the root element.
- **Rule resolved (R14 guardrails).** `pnpm lint` rejects a fixed `data-testid` string in `libs/ui` production code.

#### TD-UI-039 · `Tag` small details (resolved) · Low

- **Verified:** the remove button is 18 × 18 px (TD-UI-021). **Code:** the tag has a hardcoded negative margin (`-mr-[7px]`), a 1 px `ring-current` focus ring (TD-UI-020), and uses `rounded-md` while form controls use `rounded-lg`. `title` is passed through, but a truncated tag has no tooltip by default.
- **Recommendation:** make the remove button an icon-only `Button` (TD-UI-005), and replace the margin with a spacing token.
- **Decision:** no.
- **Resolved (UI data display, part C).** The remove button is the kit icon-only `Button` and the negative margin is a spacing utility (`-mr-1`).

#### TD-UI-040 · `KpiCard` (resolved) · Medium

- **Verified:** the component has no consumer in the app (0 uses). **Verified:** the loading skeleton has no `aria-busy`, no role and no text, so assistive technology reads nothing.
- **Code:** hardcoded `min-h-[114px]`, `text-[27px]`, sparkline defaults of 94 × 35 and stroke width 2 (TD-UI-014, TD-UI-018). `aria-label` and `aria-labelledby` are set on a `div` with no role. The sparkline `svg` block is written twice (children and data variants). `isLoading` replaces children, so a compound card cannot show a skeleton of its own shape.
- **Recommendation:** add `role="group"`, a loading label, tokens for size and one sparkline element.
- **Decision (product owner):** keep it; it was built in advance for a planned feature.
- **Resolved (UI data display, part C).** `role="group"` when the card has a name, `aria-busy` and a hidden loading text while loading, one sparkline element, and `min-h-kpi` from a theme token.

#### TD-UI-041 · `Card` and `EmptyState` (resolved) · Low

- **Code:** `Card` has 16 uses in 11 files. `EmptyState` has 2 (`MarkdownViewer`, `FaqModal`). An earlier version of this entry said "no consumer" for `EmptyState` because a search missed JSX that wraps onto the next line; the counts here were redone with a multi-line aware search.
- **Code:** `Card` renders `children &&`, so a child of `0` shows nothing, uses a type assertion for `ref` and has a fixed `p-5` with no density option. `EmptyState` has `text-sm sm:text-base`, `sm:text-[13px]` and fixed widths (`max-w-sm`, `max-w-md`) that are not tokens. `Card` takes props (`title`, `actions`, `footer`) while `KpiCard` and `EmptyState` use slots, so the kit has two composition styles.
- **Recommendation:** pick one composition style for new components (props with optional slots), and use tokens for sizes.
- **Partly resolved (UI foundations, part C).** `Card` takes `titleAs` (default `h3`) and `EmptyState` has a `compact` prop. The `children &&` check, the fixed `p-5` and the non-token sizes remain open.
- **Resolved (UI data display, part C).** `Card` renders a `0` child inside its body wrapper and uses `p-card`; `EmptyState` widths are the `--container-empty-state` and `--container-empty-description` tokens. The kit keeps its two composition styles.

> The next seven findings cover the overlays: `Confirmation`, `KeywordConfirmation`, `Tooltip`, `Toast`, the three menus and `usePopup`. Use counts in the app: `Confirmation` 10 (6 files), `KeywordConfirmation` 1, `Tooltip` 1, `DotsFloatingMenu` 1, `NotificationMenu` 1, `FloatingMenu` 0, toasts through `notify.ts`.

#### TD-UI-042 · Two modal systems, and no `Modal` in the kit (resolved) · High

- **Code:** `Confirmation` and `KeywordConfirmation` use the native `<dialog>` with `showModal()`. Nine app modals (`StopServerDialog`, `AddModModal`, `EditModModal`, `ExportPresetModal`, `ImportModsModal`, `CreateServerModal`, `SteamDiagnosticsModal`, `SteamGuardChallengeModal`, `FaqModal`) use a `div role="dialog"` with the app hook `useModalDialog`, which re-implements Escape, the Tab focus trap, the scroll lock and a workaround for stacked native dialogs (`hasStackedDialog`). The kit has no `Modal`, `Drawer` or `Popover`.
- **Verified:** an element appended to `body` with `z-index: 9999` (the toaster) is painted under the backdrop of an open native modal, and a hit test at its position returns the dialog. A toast raised while a `Confirmation` is open sits under the backdrop and its close button cannot be used. The same applies to every `usePopup` popup (`z-50`) rendered inside a native modal.
- **Impact:** focus handling, scroll lock, backdrop, animation and Escape exist twice and differ. A failure toast during a native dialog breaks the feedback contract visually.
- **Recommendation:** one kit `Modal` on the native `<dialog>`, used by every modal; `Confirmation` built on it; `useModalDialog` retired. Render toasts and popups so they stay usable above a modal.
- **Decision (product owner):** standardize on the native `<dialog>`. This is the largest overlay change.
- **Resolved (overlays, parts A and B).** The kit has one `Modal` on the native `<dialog>`, all nine app modals use it, and `useModalDialog` and `hasStackedDialog` are deleted. Scroll lock is one CSS rule. A native modal makes everything outside it inert, so a toast or popup in the top layer or in `body` cannot be clicked. The overlay host (`overlay-host`) is therefore the topmost open `Modal` dialog, else `document.body`; `PopupSurface`, `Toaster` and `Tooltip` portal into it, and the `z-popup`, `z-toast` and `z-modal` tokens order them.

#### TD-UI-043 · `Confirmation` and `KeywordConfirmation` (resolved) · Medium

- **Code:** the two components share about 70 lines (header, icon, close button, cancel and confirm buttons, timer text) and differ only by the keyword input. Both hardcode `backdrop:bg-black/50` (TD-UI-011) and `rounded-2xl`. The corner close button and `Cancel` do the same thing, and the close button uses `isIconOnly` (TD-UI-005).
- **Code:** in `KeywordConfirmation` the input has no label (the keyword is its placeholder), and the instruction "Type ... to confirm" is a sibling paragraph not linked with `aria-describedby`.
- **Code, to verify in the running app:** a confirm click closes the native dialog first and then calls `onConfirm`. The app passes `isLoading={mutation.isPending}` from five call sites, but by then the dialog is already closed, so the spinner and the blocked Escape are never visible. The Storybook stories cannot show this, because they unmount the dialog on confirm.
- **Recommendation:** build both on a shared `ConfirmDialogShell`, label the keyword input, and decide the confirm flow: either keep the dialog open until the action ends (then `isLoading` works), or remove `isLoading`.
- **Decision (product owner):** the dialog stays open with a spinner while the action runs, then closes when it ends. `isLoading` stays and must work. On failure the dialog stays open and the error toast shows (see TD-UI-042).
- **Resolved (overlays, part A).** Both are built on `ConfirmDialogShell` over `Modal`, use tokens for the scrim and border, and label the keyword input with a linked instruction. Confirm only calls `onConfirm`; the caller keeps the dialog mounted while the action runs (`isLoading`) and unmounts it on success. All call sites follow this, except the synchronous discard prompt, which closes at once. The failure toast over the dialog needs part B (top layer).

#### TD-UI-044 · `Tooltip` (resolved) · Medium

- **Code:** the trigger is wrapped in an extra `span.inline-flex`, which can change the layout of the child. The tooltip opens on hover and focus only, so it never appears on a touch device. The 250 ms and 100 ms delays and `shadow-md` are hardcoded, two `data-testid` values ship in the DOM (TD-UI-038), and `children as ReactElement` is a cast with no runtime guard. It has one consumer (`SaveButton`).
- **Decision (product owner):** a tooltip does nothing on touch devices. It is a hint for hover and keyboard focus, so essential text must not live only in a tooltip.
- **Recommendation:** read the delays from tokens, remove the wrapper where possible, and decide the touch behavior.
- **Decision:** no.
- **Resolved (overlays, part B).** No wrapper: the child gets the ref, `aria-describedby` (while open) and handlers. Touch is ignored. The delays are `TOOLTIP_OPEN_DELAY_MS` and `TOOLTIP_CLOSE_DELAY_MS`. A non-element child renders as is. The tooltip renders in the overlay host.

#### TD-UI-045 · `Toast` (resolved) · Medium

- **Verified:** the close button is 22 × 22 px (TD-UI-021), the title is an `h3` inside a live region, and the toaster container has `z-index: 9999` while every other popup uses `z-50` (there is no z-index scale, TD-UI-042).
- **Code:** every toast lasts 4000 ms, errors included. A failure toast is the contract's only signal of an error, and a long description can be gone before it is read. The `info` type uses the brand color (the product owner decided that `info` uses the info token everywhere, TD-UI-035). The type is `error`, while `Tag`, `StatusTag` and `NotificationMenu` say `danger` and `Notice` accepts both (four vocabularies).
- **Decision (product owner):** an error toast stays until the user dismisses it.
- **Recommendation:** per-type default durations, a `danger` name everywhere, and a non-heading title element.
- **Decision:** no.
- **Resolved (overlays, part B).** Default durations: success and info 4000 ms, warning 6000 ms, danger until dismissed. The title is a `p`, the live region is the toast root only, the dismiss target is 24 px, and the container uses `--z-toast` and the overlay host.

#### TD-UI-046 · The three menus overlap (resolved) · Medium

- **Code:** `FloatingMenu` and `DotsFloatingMenu` share about 90 lines (trigger ref merge, closing when disabled, focusing the first option, arrow, Home and End handling). `FloatingMenu` supports no disabled options while `DotsFloatingMenu` does. `FloatingMenu` picks one value, as `Select` does, with a different role (`menuitemradio` against `listbox`). `DotsFloatingMenu` keys options by `label`, so two equal labels collide. The triggers are raw `button` elements with a 1 px focus ring (TD-UI-005, TD-UI-020), and `aria-controls` points at a menu that does not exist while closed (TD-UI-025). These two menus are the only popups that use `--shadow-dropdown` (TD-UI-029).
- **Decision (product owner):** keep `FloatingMenu` (built in advance) and define the split: `Select` for form fields, `FloatingMenu` for toolbar and filter choices. Document it in the component stories.
- **Recommendation:** one `useMenuKeyboard` hook for both, disabled options in both, and a key from a stable id.
- **Decision:** no.
- **Resolved (menus, part C).** `useMenuKeyboard` serves both menus. `FloatingMenu` and `DotsFloatingMenu` support disabled options, key options by `value` and `id`, and render their triggers with the kit `Button`. The split is documented in the stories and the design system.

#### TD-UI-047 · `NotificationMenu` (resolved) · Medium

- **Verified:** at a 390 px viewport the panel is 384 px wide and spans 8 to 392 px, so it overflows the right edge (more on a 360 px phone). `usePopup` returns a `maxWidth`, but the panel ignores it and uses a fixed `w-96`.
- **Verified:** the per-item dismiss button (22 × 22 px) has `opacity: 0` at rest and appears on hover or focus, so touch users never see it.
- **Code:** the row content is written twice (button variant and `div` variant, about 35 duplicated lines). The empty state re-implements `EmptyState`. The panel is a `role="dialog"` popover that moves focus in but does not trap it. It hardcodes `text-[10px]`, `text-[11px]` and `max-h-84`. It has one consumer (`Header`).
- **Recommendation:** apply `maxWidth` from `usePopup` with a `w-[min(24rem,100vw-1rem)]` style size, always show the dismiss control (or show it on touch), extract one row layout, and reuse `EmptyState`.
- **Decision:** no.
- **Resolved (accessibility fixes in components in use).** The panel width follows the viewport and the dismiss button is always visible. The row layout is one `NotificationRow` and the panel id comes from `usePopup` (menus, part C).

#### TD-UI-048 · `usePopup` (resolved) · Medium

- **Code:** nine components use the hook (`Select`, `Autosuggest`, `DatePicker`, `TagInput`, `TagSelect`, `FloatingMenu`, `DotsFloatingMenu`, `NotificationMenu`, `TableColumnVisibility`), and each one re-implements the same surrounding code: ref merge (TD-UI-019), closing when disabled, focus on open, and the popup surface (TD-UI-029).
- **Code:** the hook closes the popup on Escape through its own document listener. That is the root cause of the `TagInput` state mismatch in TD-UI-031: the component computes "open" from its own state, so after Escape its listbox stays in the DOM, hidden.
- **Code:** popups render in `document.body` with `z-50`, so inside a native modal they fall under it (TD-UI-042).
- **Recommendation:** make the hook return props for the trigger and the popup (ref, ARIA, keys), own the open state, and render in the top layer.
- **Decision:** no.
- **Resolved (overlays, part B).** `usePopup` returns `triggerProps` and `popupProps` (ref, `aria-expanded`, `aria-haspopup`, `aria-controls` only while open, popup id and role). The nine components spread them, `TagInput` reads its open state from the hook, and `PopupSurface` portals into the overlay host.

> The next five findings cover `Table`, `TableColumnVisibility` and `TableBulkActions` (one consumer: `ModsView`). The drag-and-drop hook `useSortableList` is covered in TD-UI-075.

#### TD-UI-049 · `Table` accessibility (resolved) · High

- **Verified:** the scroll region (`role="region"`) has no `tabindex`, though it carries focus styles. A keyboard user cannot scroll a table that is wider than its container.
- **Verified:** `aria-selected` is set on three `<tr>` elements in a plain table. ARIA allows it on rows only in a `grid` or `treegrid`, so the selection is not announced.
- **Verified:** a sortable `<th>` is a clickable cell with `role="columnheader"` and `tabindex="0"`, with no button inside. Enter sorts and a 2 px focus ring shows, but assistive technology does not announce a control.
- **Code:** when a consumer passes `aria-label` (`ModsView` does), the region and the `<table>` both receive it, so the name is read twice. `isClickable` rows only change the cursor: they have no keyboard access and no role.
- **Recommendation:** make the region focusable (`tabIndex={0}`) and name only one element, put a `<button>` inside sortable headers (keep `aria-sort` on the `<th>`), show selection with a checkbox column instead of `aria-selected`, and open a clickable row from a link or button in its first cell.
- **Decision:** no.
- **Resolved (accessibility fixes in components in use).** The scroll region is focusable and named once, sortable headers contain a button and `aria-selected` is removed. A checkbox column and keyboard access for clickable rows are not built because no screen uses them.

#### TD-UI-050 · `Table` API (resolved) · Medium

- **Code:** in `TableHead`, `{...props}` is spread after the internal `onClick`, `onKeyDown` and `tabIndex`. A consumer's `onKeyDown` therefore replaces the sort key handler (the handler calls `props.onKeyDown` itself, but the spread then overwrites it).
- **Code:** `TableSortDirection` is `'asc' | 'desc' | false | null`, plus `undefined`: `false` means sortable but unsorted, `undefined` means not sortable (unless `onSort` is set), `null` shows no icon. Three "not sorted" values.
- **Code:** `TableEmptyProps` declares `children`, `aria-label` and `data-testid`, and `children` is never rendered. `TableEmpty` uses an `h5` for its title (see TD-UI-037). Every sub-component type repeats `className` and `children`, which `HTMLAttributes` already has.
- **Code:** the column checkboxes get the id `col-toggle-<column id>`, which collides when two tables share a page. The table has no loading state (skeleton rows) and no sticky header. `first:pl-5 last:pr-5` and the row paddings are hardcoded (TD-UI-018).
- **Recommendation:** spread `props` first, then the internal handlers, and use one sort-state type (`'asc' | 'desc' | 'none'`, with sortability from `onSort`). Add a loading state, because every list needs one for the feedback rules.
- **Decision:** no.
- **Resolved (UI data display, part C).** Consumer props are spread first. One sort type (`asc`, `desc`, `none`) with sortability from `onSort`. `TableEmpty` drops its unused props. Column checkbox ids use `useId`. `TableBody` has `isLoading`, `loadingRows` and `loadingColumns` (skeleton rows, `aria-busy`, one status). No sticky header.

#### TD-UI-051 · Empty states are built four times (resolved) · Medium

- **Code:** `TableEmpty`, `NotificationEmptyState` (in `NotificationMenu`), `EmptyState`, and the plain text rows in `TagSelect` all draw an icon circle, a title and a description with different sizes and heading levels (`h5`, `p`, `h3`).
- **Recommendation:** `TableEmpty` and `NotificationMenu` render `EmptyState` with a compact variant.
- **Resolved (UI foundations, part C).** `EmptyState` has a `compact` prop. `TableEmpty` and the `NotificationMenu` empty state render it. The plain text row in `TagSelect` is unchanged.

#### TD-UI-052 · `TableColumnVisibility` (resolved) · Medium

- **Verified:** after the menu opens, focus stays on the trigger and does not move to the search field. The focus effect runs while the popup is still `visibility: hidden`, so `focus()` has no effect (`DatePicker` avoids this by waiting for the position).
- **Verified:** the search field has no label. "Show all" and "Reset to default" are raw buttons of 48 × 16 px and 89 × 16 px (TD-UI-021) styled as links. They should use the `text` `Button` variant (TD-UI-007). The reorder handle is 22 × 22 px. At 390 px the panel fits (8 to 296 px).
- **Code:** Escape is handled twice (the component and `usePopup`). `w-72`, `maxHeight ?? 400`, `text-[10px]` and `text-[11px]` are hardcoded. The panel is the second copy of "search inside a popup" (`TagSelect` has the first). A stale comment refers to an image, "Header matching Editor.png". The popup uses `animate-in` (TD-UI-034).
- **Recommendation:** focus the field once the popup is positioned, use `Input` and `Button` inside the panel, and share the popup shell (TD-UI-029).
- **Decision:** no.
- **Resolved (accessibility fixes in components in use).** Focus moves to the search field when the menu opens (the popup is no longer `visibility: hidden` while it is placed) and the field has a name. The kit `Button`/`Input` swap remains (R8).

#### TD-UI-053 · `TableBulkActions` (resolved) · Low

- **Verified (also in the product owner's screenshots):** the bar overflows and its items overlap. At 390 px "Bulk edit" and "Clear selection" overlap. In a wider container (about 470 px) "Clear selection" overlaps "Delete". The action group is `whitespace-nowrap` with `min-w-0` and the clear button is `shrink-0`, so nothing wraps or shrinks. The bar needs to wrap its actions (or scroll them) at any width.
- **Code:** no consumer (keep: built in advance). The selected count is not in a live region, so a screen reader does not hear it change. The region name "Table bulk actions" and the "item(s) selected" plural are fixed English text. The clear button is a raw 36 px button (TD-UI-005, TD-UI-007), and `px-5` repeats the table's cell padding as a magic number.
- **Recommendation:** make the count a polite live region, take the strings as props with defaults, and use the kit `Button`.
- **Decision:** no.
- **Resolved (accessibility fixes in components in use).** The bar wraps and the count is a polite live region. Strings as props and the kit `Button` remain (R13, R8).

#### TD-UI-054 · `Table` on phones (resolved) · Medium

- **Verified:** at 390 px the content (458 px) scrolls inside its region (286 px). The page itself does not overflow. On the Mods page the enabled switch and the row menu were off-screen, and after scrolling to them the mod name was gone.
- **Decision (product owner):** horizontal scrolling inside the table is acceptable on phones. The fixed-size parts around it (the bulk actions bar, TD-UI-053) must still not overflow. Added 2026-12-10: keep the switch and the row menu in view.
- **Resolved.** Below 768 px the Mods table pins the enabled and actions columns to the right edge, and the rest scrolls under them. The kit `Table` is unchanged.

> The next four findings cover `Tabs` (`Tabs`, `TabList`, `TabTrigger`, `TabContent`). The app uses `Tabs` with the `items` prop in three places (`FaqModal`, `AddModModal`, `ImportModsModal`) and `TabContent` in two. `TabList` and `TabTrigger` are used only in stories.

#### TD-UI-055 · Tab lists overflow on narrow screens (resolved) · Medium

- **Verified:** at 320 px wide, all three tested stories overflow. The underline list ends at 489 px (the page grows to 489 px wide), and the segmented lists end at 475 px and 405 px. The list has `overflow: visible`, so nothing scrolls or wraps. The measured lists are 362 to 432 px wide, so the four-tab segmented list also overflows a 390 px phone.
- **Recommendation:** make the list horizontally scrollable (with the active tab scrolled into view and no visible scrollbar), as the product owner accepted for tables.
- **Decision (product owner):** yes, a horizontally scrollable tab list with the active tab scrolled into view.
- **Resolved (accessibility fixes in components in use).** The tab list scrolls horizontally and the active tab scrolls into view.

#### TD-UI-056 · `Tabs` accessibility and keyboard order (resolved) · Medium

- **Verified:** arrow keys, Home and End move focus and selection with wrap-around, and inactive tabs have `tabindex="-1"`. This part is correct.
- **Verified:** 2 of 3 triggers have an `aria-controls` that points at a panel that is not in the DOM, because inactive panels are unmounted (TD-UI-025 has the same pattern in `Select`).
- **Verified:** the count badge is `aria-hidden`, so counts such as "12" or "24" are not part of the tab's accessible name.
- **Code:** arrow-key order comes from an array that effects fill in mount order. A tab that appears later is appended at the end even when it renders in the middle. Selection follows focus, so every arrow press calls `onChange` and mounts or unmounts a panel. Every panel has `tabIndex={0}`, which the WAI-ARIA pattern recommends only when the panel has no focusable content.
- **Recommendation:** read the tab order from the DOM (`[role="tab"]` inside the list), set `aria-controls` only when the panel is mounted, give the badge a visually hidden text, and keep panel `tabIndex` only when needed.
- **Decision:** no.
- **Resolved (UI data display, part C).** Arrow order reads `[role="tab"]` from the DOM. `aria-controls` only for mounted panels. The count is part of the tab name. Panel `tabIndex` is unchanged.

#### TD-UI-057 · `Tabs` API and details (resolved) · Medium

- **Code:** `aria-label` and `ariaLabel` both exist on `Tabs` and on `TabList` (two names for one prop, as in TD-UI-016). The default tab is `items[0]` even when that tab is disabled. With the compound API and no `defaultValue`, no tab is active and no panel shows. `containerClassName || 'space-y-4'` replaces the default spacing instead of merging with it. The context value is a new object on every render, so all tabs re-render. `item.label as ReactNode` is a needless cast. The ref merge is the eleventh copy (TD-UI-019). Other values are hardcoded: `text-[11px]` on the badge, `gap-6`, a 1 px focus ring (TD-UI-020) and the 32 px segmented height (TD-UI-012).
- **Recommendation:** one `aria-label` prop, skip disabled items for the default, merge class names, and memoize the context.
- **Decision:** no.
- **Resolved (UI data display, part C).** One `aria-label` prop, the default tab skips disabled items (compound triggers claim the default on mount), `containerClassName` merges with the spacing, the context is memoized and the cast is gone.

#### TD-UI-058 · Tab selection has no motion (resolved) · Low

- **Code:** the active tab changed instantly (only the color and border transitioned). The product pillar "modern UI/UX" names smooth animations.
- **Decision (product owner):** first closed with no change; reopened 2026-12-10: add a sliding indicator.
- **Resolved.** `TabList` draws one highlight (a segment, or a 2 px line in the underline variant) that slides to the selected tab. It follows size changes, and the reduced-motion rule (TD-UI-034) makes the move instant.

> The next four findings cover `CodeEditor` and `CodeDiffView` (CodeMirror 6), each used once in the app (`ServerConfigCard`, `ConfigRevisionsPanel`). This component is in good shape. **Verified** as correct: Tab leaves the editor (no keyboard trap), the content has `role="textbox"`, `aria-multiline="true"` and the label. **Code:** both are lazy-loaded in the app, every token the theme uses is defined, and the utilities and the language mode have their own tests.

#### TD-UI-059 · Read-only editor and diff cannot be reached with the keyboard (resolved) · High

- **Verified:** in `readOnly` mode the content has `contenteditable="false"` and no `tabindex`, and the scroller has `tabindex="-1"`. Pressing Tab skips the editor, although its content scrolls. A keyboard or screen-reader user cannot scroll or select the text. `ServerConfigCard` shows the config this way whenever the user is not editing.
- **Verified:** the diff container (`role="group"`) has `tabindex="-1"`, and the diff content is read-only, so the same applies to `CodeDiffView`.
- **Recommendation:** add `tabindex="0"` to the read-only content (through `EditorView.contentAttributes`) and to the diff panes, and keep the visible focus style.
- **Decision:** no.
- **Resolved (accessibility fixes in components in use).** The read-only editor and the diff panes take focus with Tab and show a focus ring.

#### TD-UI-060 · The search panel and the theme do not follow the kit (resolved) · Medium

- **Verified:** the built-in search panel (Ctrl+F) uses 25 px high controls (kit controls are 36 px), 13 × 13 px checkboxes and an 8 × 18 px close button. Its labels are CodeMirror's English defaults ("next", "previous", "all", "match case", "regexp", "by word", "replace", "replace all"), and the app's i18n does not reach them.
- **Code:** `aegis-theme.ts` hardcodes `12px`, `6px`, `3px`, `0.6em` and `1.6` (TD-UI-014, TD-UI-018). It reads the base tokens (`--color-danger`, `--color-warning`) while the components read the semantic `--color-status-*` tokens, so the kit has two token layers for the same colors.
- **Recommendation:** replace the panel with one built from the kit's `Input`, `Checkbox` and `Button` (CodeMirror accepts a custom panel), with translated labels. Use named tokens for the sizes and read the semantic color tokens.
- **Decision (product owner):** rebuild the panel from the kit components.
- **Resolved (UI editor and logs, part D).** The editor search panel is built from the kit `Input`, `Checkbox` and `Button` (36 px controls, labels from `messages.codeEditor.search`). The theme uses named constants and the semantic `--color-status-*` tokens. `CodeDiffView` keeps the default panel.

#### TD-UI-061 · `CodeDiffView` (resolved) · Medium

- **Verified:** at 390 px the side-by-side layout gives two panes of 146 px each, and each scrolls sideways (373 px of content in 146 px). The unified layout fits.
- **Code:** the whole CodeMirror instance is rebuilt whenever any prop changes. Changes are marked only by tint and gutter color (WCAG 1.4.1, use of color), and the side-by-side layout has no `+` or `-` markers. `ariaLabel` is optional, so the group can be unnamed. The component has no `ref`, so the page cannot focus it.
- **Recommendation:** fall back to the unified layout on narrow containers, require a name, and add a text marker for added and removed lines.
- **Decision (product owner):** the side-by-side layout switches to unified automatically on narrow containers.
- **Resolved (UI editor and logs, part D).** `CodeDiffView` switches to unified below 480 px (`DIFF_SIDE_BY_SIDE_MIN_WIDTH`), `ariaLabel` is required, and a `+`/`-` gutter marks changed lines. The editor is no longer rebuilt for unrelated props. No `ref` was added.

#### TD-UI-062 · `CodeEditor` API and large documents (resolved) · Low

- **Code:** it is not a form field like the other controls (TD-UI-028): there is no `label`, `id`, `name`, `required` or `error` prop and no `onBlur`. The container uses a 1 px focus ring (TD-UI-020). `onChange` serializes the whole document (`doc.toString()`) after every edit, which costs time in proportion to the file size.
- **Not verified:** no measurement was made. The only editing consumer is `serverDZ.cfg`, which is small. This matters if large files (for example `types.xml`) get an editor.
- **Recommendation:** give it the same field props as the other controls through the shared field shell, and revisit `onChange` (a debounced or on-demand value) before a large-file editor is built.
- **Decision:** no.
- **Resolved (UI editor and logs, part D).** `CodeEditor` takes `id`, `label`, `name`, `required`, `error`, `onBlur` and `disabled` through the field shell, and a click on its label focuses the editor. The focus ring is the 2 px token. The `onChange` cost for large files is not measured and not changed.

> The next three findings cover `LogViewer`. It has no consumer yet: it is `DSM-00207`, and the live RPT page `DSM-00208` will use it. **Verified** as correct: the scroll area is a focusable `role="log"` region with a 2 px inset focus ring, and the windowing works (44 to 65 rows are in the DOM for 100,000 lines). The warning color has a 5.32:1 contrast on the default light theme (the other themes are not measured, see the contrast question in the design system document).

#### TD-UI-063 · The status region announces every new line (resolved) · Medium

- **Verified:** while following is paused, the `role="status"` text ("Following paused. 11 new lines.") changed 10 times in 4 seconds, once per incoming line (the story adds one line every 0.4 s). A screen reader announces each change. The component's own comment says that announcing each line would drown a screen reader on a busy server (hundreds of lines per second).
- **Recommendation:** announce once when following pauses, and drop the running count from the live region (the visible button already shows it). If a count is needed, update it at a coarse interval.
- **Decision:** no.
- **Resolved (UI editor and logs, part D).** The status region says "Following paused" once and has no running count. The visible Jump to latest button keeps the count.

#### TD-UI-064 · Windowing limits copy and find (resolved) · Medium

- **Verified:** in the 100,000-line story, Ctrl+A selects only the 44 rendered rows, so copying gives 44 lines, not the log. **Code:** the browser's find (Ctrl+F) also sees only rendered rows. **Code, not verified:** the horizontal scroll width follows the widest rendered row, so it can change while scrolling when line lengths differ (the story's lines have equal length).
- **Recommendation:** document the limit in the component, and keep `DSM-00210` (filter by text) and `DSM-00211` (download the full file) ahead of the release of the live log page.
- **Decision (product owner):** `DSM-00210` and `DSM-00211` are enough for search and the full copy. No "Copy all" in the viewer.
- **Resolved (UI editor and logs, part D).** The windowing limit (Ctrl+A, copy and find see only rendered rows) is documented in the component. No code change, as decided.

#### TD-UI-065 · `LogViewer` API and tokens (resolved) · Low

- **Code:** `height` is a fixed pixel number, so the viewer cannot fill the available space or follow the viewport on a phone. `label` and `emptyMessage` use different names from the rest of the kit (`ariaLabel`, `emptyText`). Severity colors use the base tokens `--color-danger` and `--color-warning` (the two token layers in TD-UI-060). The row height, overscan and `text-xs` are named constants or classes, but not tokens (TD-UI-018). The default `detectLogSeverity` matches the word "error" anywhere, so a line such as a player named "Error" is colored as an error.
- **Recommendation:** accept a CSS height (or fill the parent), unify the prop names, read the semantic color tokens, and anchor the severity match to the log format.
- **Decision:** no.
- **Resolved (UI editor and logs, part D).** `height` takes a number or a CSS value, props are `ariaLabel` and `emptyText`, severity uses the semantic tokens, and `detectLogSeverity` is anchored to the log format. The whole words exception, crash and fatal still color a line as an error.

#### TD-UI-066 · `Breadcrumbs` is unused while the header builds its own (resolved) · Medium

- **Code:** the kit component has no consumer. `Header.tsx` renders its own `<nav aria-label="Breadcrumb">` with the router `Link` and a `ChevronRight`, as plain elements, not a list. The kit version cannot take a router link directly: `BreadcrumbLink` renders `<a href>` and, with `asChild`, only merges `className` into the child (the other props are not forwarded).
- **Verified:** the ellipsis button is 18 × 18 px and a text link is 16 px high (TD-UI-021). After the ellipsis is clicked the trail cannot collapse again. It fits at 320 px.
- **Code:** the collapse does not check that anything is hidden: with `maxItems` just below the item count, the ellipsis can replace nothing. The current page is a `span` with `role="link"` and `aria-disabled`, where `aria-current="page"` alone is enough. `ref` is accepted by the link type but forwarded only for `<a>`. The ellipsis label "Show more breadcrumbs" is fixed English, and the focus ring is 1 px (TD-UI-020).
- **Recommendation:** make the kit component fit the router (`asChild` forwarding all props, or a `renderLink` prop), replace the header's inline trail with it, and fix the collapse and the markup.
- **Decision (product owner):** yes, replace the header's inline trail with the kit `Breadcrumbs` once the router fit is fixed.
- **Resolved (UI data display, part C).** `BreadcrumbLink` with `asChild` forwards all props and the ref. The collapse hides at least one item and can be undone. The current page has `aria-current="page"` only. `Header` renders the kit `Breadcrumbs`.

> The next two findings cover `FileUploader`, used once (`ImportModsModal`, a `.json` preset up to 2 MB).

#### TD-UI-067 · `FileUploader` semantics and focus (resolved) · Medium

- **Verified:** the drop zone is a `div` with `role="button"`. Its accessible name is only the label ("Upload File"). The visible instruction ("Click to upload or drag and drop") and the constraints (".json • up to 500 KB") are in neither the name nor the description (`aria-describedby` has only the helper text).
- **Verified:** `aria-invalid` is set on the `role="button"` element, always rendered (`false` or `true`). ARIA does not support it on a button, so it is ignored. The focus ring is 1 px (TD-UI-020).
- **Verified:** after a file is dropped, the drop zone is replaced by the file card and focus moves to `body`. Nothing is announced when a file is selected or removed (no live region). The remove button is 28 × 28 px and is labeled only "Remove file", without the file name.
- **Code, not verified:** the hidden `required` file input has no `onInvalid` handler, so a native validation bubble would appear at the hidden input's position (`DatePicker` handles this case).
- **Recommendation:** use a native `<button>` for the drop zone, describe it with the constraints, move focus to the file card after selection and back to the drop zone after removal, announce the file name politely, and include the name in the remove label. Handle `onInvalid` as `DatePicker` does.
- **Decision:** no.

- **Resolved (UI controls, part B).** The drop zone is a native button described by the prompt, constraints, helper and error. There is no `aria-invalid` on it. Focus moves to the file card after selection and back to the drop zone after removal. A polite status announces both. The remove label names the file. A hidden `onInvalid` focuses the drop zone.

#### TD-UI-068 · `FileUploader` behavior and API (resolved) · Low

- **Verified:** dropping two files keeps the first and ignores the second without a message.
- **Code:** `customClassName` is marked "Legacy" in its own type (TD-UI-013), and `className` styles the drop zone or the file card depending on the state. The error text is 12 px with an icon, a fourth error style (TD-UI-022). The messages are fixed English. `text-[11px]`, `border-2` and `p-6` are hardcoded (TD-UI-018). The component only selects a file, with no upload or progress, despite its name. The code carries "GUARD-01" to "GUARD-03" comments that add noise. It reports a rejected file through `onError` and an inline message, and the consumer must add the red toast required by the feedback contract.
- **Recommendation:** remove `customClassName`, share the field shell and the error style, and add the message for extra files.
- **Decision (product owner):** when several files are dropped, the component says that only one is used ("Only one file is allowed. Using preset.json.").

- **Resolved (UI controls, part B).** Several dropped files keep the first and show "Only one file is allowed. Using NAME." `customClassName` and the guard comments are gone (the file split into `FileUploaderParts.tsx`).

#### TD-UI-069 · `HeroBanner` (resolved) · Low

- **Context:** no page uses it. The product owner's rule is to keep components built in advance for a planned feature. The colors are covered by TD-UI-010. Whether it gets a role is the open "section voice" question in the design system document.
- **Verified:** at 390 px the banner fits (no page overflow) and the background image request succeeds. The banner is dark in every theme, because the default scrim is a fixed dark gradient (this is the exception TD-UI-010 asks to document).
- **Code:** `backgroundImage` goes into an inline style as `url('${backgroundImage}')` without escaping, so a URL with a quote or a parenthesis breaks the declaration. Passing `scrimClassName` replaces the whole default gradient, so a custom scrim can remove the protection that keeps the white text readable on the image. The `ref` type is `Ref<HTMLDivElement>` while `as` can be `section`, `article` or `header`. The size values are hardcoded (`min-h-[180px]`, `text-[32px]`, `text-[10px]`, `text-[13px]`, `p-6 sm:p-7`, TD-UI-014, TD-UI-018). The heading prop is `titleAs` here, `titleLevel` in `Card` and `titleAs` plus `as` in `EmptyState` (TD-UI-037). It has two composition styles (props, or nine slot components plus statics), like `EmptyState` and `KpiCard` (TD-UI-041).
- **Recommendation:** encode the image URL (or set it through a CSS variable), keep a minimum contrast scrim whatever `scrimClassName` says, type the ref from `as`, and use tokens for sizes.
- **Decision:** no.
- **Resolved (UI data display, part C).** The image URL is escaped, a base scrim always stays and `scrimClassName` adds a layer, the ref follows `as`, and the height comes from the `min-h-hero` token. `p-6 sm:p-7` stays (spacing scale).

#### TD-UI-070 · `Loader` and the other spinners (resolved) · Medium

- **Verified:** with `prefers-reduced-motion: reduce` emulated, all three variants keep animating (`spin`, `loader-bounce`, `loader-pulse`). This extends TD-UI-034.
- **Code:** the app draws a spinner in five ways. The kit `Loader` has one use (`ActiveSessionsCard`). `FaqModal` uses `Loader2` directly, `RootFallback` and `SteamDiagnosticsModal` draw a CSS ring by hand, and `Autosuggest` and `Button` use `Loader2` with their own sizes. Only the `spinner` variant is used; `dots` and `pulse` have no consumer.
- **Code:** `customClassName` duplicates the container class prop (TD-UI-013). The color is fixed to the brand color with no way to inherit it. The animation delays, bounce heights and sizes are inline or hardcoded (TD-UI-018). The default label "Loading..." is fixed English. Every `Loader` is a `role="status"` live region (TD-UI-036).
- **Recommendation:** one `Loader` (or one `Spinner` primitive) used by `Button`, `Autosuggest`, `FaqModal`, `RootFallback` and `SteamDiagnosticsModal`, with a `currentColor` option, tokens for sizes, and a reduced-motion behavior (slower spin, or a non-moving indicator).
- **Decision (product owner):** keep the `dots` and `pulse` variants.
- **Partly resolved (UI foundations, part C).** One `Loader` (`variant`, `size`, `label`, `decorative`, `className`) takes its color from `currentColor`. `Button`, `Autosuggest`, `FaqModal`, `RootFallback` and `SteamDiagnosticsModal` use it, and the label comes from the message provider.
- **Resolved.** The reduced-motion behavior came with TD-UI-034: the loader spin slows to a 1.5 s turn and the other animations stop.

#### TD-UI-071 · `Pagination` (resolved) · Medium

- **Verified:** at 390 px the full footer story overflows: the last button ends at 880 px and the page becomes 880 px wide. The root is `flex` without `flex-wrap`. The one consumer (`AddModModal`) works around it with `className="flex-wrap gap-y-2"`.
- **Verified:** a focused page button that becomes `disabled` drops focus to `body`. The consumer passes `disabled={searchMutation.isPending}`, so after a keyboard user presses a page button, every button is disabled while the search runs and focus is lost.
- **Code:** nothing announces a page change (no live region and no focus move to the results). `role="navigation"` is redundant on `<nav>`. The buttons are raw `<button>` elements with a 2 px ring without offset (TD-UI-005, TD-UI-020). The strings ("Showing ... items", "Rows per page:", "Go to next page", "Page 3") are fixed English (see TD-UI-072). The select width `w-20` is hardcoded, and a `pageSize` that is not in `pageSizeOptions` shows an empty select. The ellipsis is the text "..." instead of one character or icon. `getPaginationItems` has no test of its own and is covered only through the component test.
- **Recommendation:** wrap by default and stack the counter above the buttons on narrow screens, keep focus (use `aria-disabled` while loading, as the pending state is short), announce "Page 3 of 10" in a polite status, and add a unit test for `getPaginationItems`.
- **Decision (product owner):** use `aria-disabled` while loading so keyboard focus stays on the button.
- **Resolved (accessibility fixes in components in use).** The footer wraps, page buttons use `aria-disabled` while loading so focus stays, and a polite status announces the page. Strings as props remain (R13).

#### TD-UI-072 · Kit strings are fixed English (resolved) · Medium

- **Code:** the kit renders user-facing English text that a consumer cannot translate without a prop on every use: "Searching...", "Clear search", "A date is required.", "Cancel", "Confirm", "Dismiss notification", "Show more breadcrumbs", "Rows per page:", "Showing ... items", "Click to upload or drag and drop", "No records found", "No options found", "Loading...", "Jump to latest", the search panel labels in the code editor and more. The web app has its own i18n resources (`apps/web/src/core/i18n`), and the product owner wants locale support for `DatePicker` (TD-UI-032).
- **Decision (product owner):** the web app will be translated into at least Ukrainian, Polish, German, Italian and French, besides English. The kit therefore needs a way to receive its strings (a provider with a message map and English defaults), and its components must not build sentences from fragments. Plural rules differ between these languages (Ukrainian and Polish have several plural forms), so counts such as "3 items selected" need plural-aware messages. Dates and numbers follow the same locale (TD-UI-032).
- **Partly resolved (UI foundations, part C).** `UiMessagesProvider` and `useUiMessages` (`libs/ui/src/messages`) carry the message map with English defaults. Every kit `aria-label` literal and the loader, toast, notice, pagination, table, select, file uploader and notification menu strings come from it.
- **Resolved (translations, R13).** The web app passes translated kit messages to the provider (`apps/web/src/core/i18n/kit-messages.ts`), including plural-aware counts and the code editor phrases. Ukrainian ships. Polish, German, Italian and French are backlog item `DSM-00327`.

#### TD-UI-073 · `ProgressBar` (resolved) · Low

- **Verified:** with reduced motion emulated, the indeterminate bar keeps sliding (TD-UI-034). The fill has a contrast of 4.9 to 5.3 against the track in all four tested variants, which is enough. The track itself has only 1.05:1 against the page, so the full length of the bar is almost invisible.
- **Code:** `SteamGuardChallengeModal` renders a countdown bar with no `label` and no `aria-label`, so the `role="progressbar"` has no name. The component does not require one. The root class has three names, `className`, `containerClassName` and `customClassName` (TD-UI-013), and `...props` goes to the wrapper rather than to the progressbar element. The `11px` text, the 300 ms transition and the `h-1`, `h-2` and `h-3` heights are hardcoded (TD-UI-014, TD-UI-018).
- **Recommendation:** make `label` or `aria-label` required in the type, give the track a visible edge token, and use named tokens for the sizes and the transition.
- **Decision:** no.
- **Resolved (UI data display, part C).** `label` or `aria-label` is required, props reach the progressbar element, and the Steam Guard countdown has a name. Reduced motion came with TD-UI-034.

#### TD-UI-074 · `Skeleton` (resolved) · Low

- **Verified, correct:** the `pulse` animation stops when reduced motion is on (`motion-reduce:animate-none`). It is the only animated part of the kit that does this, so it is the pattern for TD-UI-034. The `wave` shimmer is hidden with `motion-reduce:before:hidden` (not checked visually).
- **Verified:** every skeleton is a `role="status"` region labeled "Loading...". The table placeholder story renders 14 of them and the wave story 4, so a loading screen can announce "Loading..." many times (TD-UI-036).
- **Code:** the `wave` shimmer hardcodes `via-white/15` and 1.6 s (TD-UI-011, TD-UI-018). The last line of a multi-line skeleton is a fixed `75%`. `data-testid="skeleton"` and `"skeleton-line"` ship in the DOM (TD-UI-038). The `aria-hidden` type comment ("paired with explicit aria-busy parent") does not match the code, which only checks for `true`. The app passes fixed pixel heights copied from the final content (96, 320, 448), so a content change reintroduces layout shift. `KpiCard` draws its own skeleton instead of using this component (TD-UI-040), and `Table` has none (TD-UI-050).
- **Recommendation:** one `role="status"` per loading area (or `aria-busy` on the container with the skeletons `aria-hidden`), tokens for the shimmer, and skeleton rows for `Table`.
- **Decision:** no.
- **Resolved (UI data display, part C).** `decorative` skeletons are `aria-hidden` inside one status region, `lastLineWidth` is a prop, and the shimmer uses `via-surface-hover`. The pixel heights in app screens remain.

#### TD-UI-075 · Hooks: `useSortableList` and `useDebounce` (resolved) · Low

- **Code:** `useSortableList` supports mouse drag and the keyboard (arrow keys on the handle, with locked rows respected, and the drop index math is correct). Native HTML drag and drop does not fire on most touch devices, so a phone user has no way to reorder columns. Nothing announces a move for screen readers (the only instruction is a `title` on the handle).
- **Code:** `useDebounce` is minimal and correct. `usePopup` is covered in TD-UI-048. Both hooks have tests.
- **Recommendation:** add "move up" and "move down" actions for touch (in the menu's row), and a polite status such as "Moved Name to position 3 of 7".
- **Decision:** no.
- **Resolved (UI data display, part C).** Keyboard moves in the column list announce "Moved NAME to position P of T" in a polite status. Move up and down in the menu exists. Drag-and-drop moves are not announced (the hook does not report which column moved).

#### TD-UI-076 · Sonar: four accessibility issues in the kit (resolved) · Low

- **Code (Sonar, open 2026-12-26, rated Medium for reliability), in `libs/ui/src`:**
  - `typescript:S9379`: `checkbox/Checkbox.tsx` line 83 passes `autoFocus` through. No product screen uses it on a `Checkbox`; only a kit test does.
  - `typescript:S6845`: `table/Table.tsx` line 100, `tabIndex={0}` on the horizontal scroll region.
  - `typescript:S6848`: `code-editor/CodeEditorSearchPanel.tsx` line 97 and `tag-input/TagInput.tsx` line 232, key or mouse handlers on a wrapper `div`.
- **Recommendation:** remove the `autoFocus` prop. Keep the table tab stop and accept the issue in Sonar. For the two wrappers, add `role="group"` with a label, or accept them.
- **Decision:** no.
- **Resolved (2026-12-26):** the `autoFocus` prop is removed, the wrappers have `role="presentation"`, and the table keeps its tab stop with a `NOSONAR` reason. To be confirmed by the Sonar scan.

## 2. Other known items (not yet audited)

These came up while writing the documentation. Each was verified against the code, but the areas have not had a full audit.

| ID    | Priority | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidence                                                                                                                                                                                                                                |
| :---- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TD-01 | Medium   | **Role checks were duplicated (resolved by the role model slice).** Five copies of a helper that only allowed `admin` are replaced by one shared `requireAdmin` on every admin-guarded route (37 routes), and `requireRoot` exists. Every `/api/v1/operators` route uses `requireRoot`; the setup route checks `role === 'setup'` (**Decision made**)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `apps/server/src/routes/{servers,server-mods,steam,workshop,server-config,launch-command}.ts`                                                                                                                                           |
| TD-02 | Medium   | **Fonts loaded from Google Fonts at runtime (resolved by R15).** Inter and IBM Plex Mono come from the Fontsource packages (`@fontsource/inter`, `@fontsource/ibm-plex-mono`) and are bundled with the app, Latin and Cyrillic included. The unused `apps/web/src/styles/fonts.css` is deleted. Before: offline or LAN hosts fell back to system fonts and every page load contacted Google                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `libs/ui/src/styles/fonts.css`, `apps/web/src/styles/fonts.css`                                                                                                                                                                         |
| TD-03 | Medium   | **Node version is inconsistent (resolved by server registration and data location).** Node 26 is pinned in `engines` (`>=26 <27`) and `.nvmrc`; CI reads `.nvmrc` and the README says 26                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `.github/actions/setup-workspace/action.yml`, `README.md`, `package.json`, `.nvmrc`                                                                                                                                                     |
| TD-04 | Medium   | **README is stale (done 2026-11-25: the README was rewritten).** The roadmap shows built features as unchecked and the Moderator and Viewer roles no longer exist                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `README.md` roadmap and roles sections                                                                                                                                                                                                  |
| TD-05 | Low      | **Footer quote rotation (resolved).** The quote changes every 60 s (product owner requirement, confirmed 2026-12-10). It did not on a page change: each page renders its own footer, so the quote started over and the 60 s began again. The position now comes from the time since the app opened                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `apps/web/src/features/flavor-text/use-flavor-text.ts`                                                                                                                                                                                  |
| TD-06 | Low      | **Test fixture name** carried an unrelated project name (resolved by R15: the fixture is renamed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `apps/server/src/services/server/battleye-config.service.spec.ts:25`                                                                                                                                                                    |
| TD-07 | Low      | **Seeded `admin`/`admin` account (resolved by the first-run setup, slice 3a).** `initDatabase` seeds no account, and an installation whose `admin` still has the default password gets it locked at start (**Decision made**)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `apps/server/src/services/identity/seeded-admin.ts`                                                                                                                                                                                     |
| TD-08 | Medium   | **The bell and the toasts have the wrong jobs in the code (resolved by R11 part A).** The notify functions raise toasts only, `notifyBackground` feeds the bell, and the bell history is saved per user (50 entries) and cleared on sign-out. Before: The product rule: a toast reports the result of an async request (red for failures, including server validation errors, green for success; warning and info are future), and the bell lists background events (delayed or background tasks). The code mirrors every toast into the bell (93 call sites), while background events (`server.stop.failed`, `server.restart.failed`, Steam login events) never reach it (**Decision made**; the list of background events is open). Verified in the running app on 2026-11-25: creating a server and a Steam diagnostics run raised the bell's unread count from 1 to 3, four call sites in the Steam area use info toasts (`notifyInfo`) although none are planned yet, and a page reload empties the bell because the store is not persisted | `apps/web/src/core/notifications/notify.ts`, `notification.store.ts`, `core/realtime/*.realtime.ts`, `components/layout/Header.tsx`                                                                                                     |
| TD-09 | Medium   | **Password rules were written three times in the web app and the contract (resolved).** The web form and the strength bar use `createPasswordSchema` and `checkPasswordRules` from `credentials.contract.ts`, and the form shows the server messages. Before: The change-password contract, `validateNewPassword` and `PasswordStrengthBar` hold the same 8 to 64 character rules today, so a change must be made in three places. The server side is now written once: `createPasswordSchema` in `credentials.contract.ts` serves the change-password and the setup contracts. The web copies remain                                                                                                                                                                                                                                                                                                                                                                                                                                            | `libs/api-contracts/src/lib/profile.contract.ts`, `apps/web/src/features/profile/components/PasswordRotationCard.tsx`, `PasswordStrengthBar.tsx`, `libs/api-contracts/src/lib/credentials.contract.ts`                                  |
| TD-10 | Low      | **Error codes that nothing emitted (resolved).** The three codes were removed from the contract and the web messages. Before: `INVALID_APP_ID`, `INVALID_BRANCH_NAME` and `STEAMCMD_PROCESS_TERMINATED` are in the contract (and have web messages) but no server code uses them. `AUTH_FORBIDDEN_ADMIN_REQUIRED` is resolved: `requireAdmin` emits it. The other three stay open. `AUTH_SETUP_ALREADY_COMPLETE`, `AUTH_SETUP_SESSION_EXPIRED` and `AUTH_USERNAME_TAKEN` are emitted by the login and setup routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `libs/api-contracts/src/lib/error.contract.ts`                                                                                                                                                                                          |
| TD-11 | Low      | **No automated check for drift between web, contract and server (resolved by R14).** Unit tests check every API client method and path against the routes the server registers (`api-client-routes.drift.spec.ts`), and every live event the web listens for against the `*_EVENT` constants of the contracts (`live-events.drift.test.ts`). Before: a manual comparison on 2026-11-24 found no mismatch in endpoints (55 server routes against 50 client calls, the rest are `EventSource` streams or query-string variants) and every contract error code has a web message (enforced by the `TranslationCatalog` type). Nothing keeps it that way for routes and events                                                                                                                                                                                                                                                                                                                                                                       | `libs/api-client`, `apps/server/src/routes`, `apps/web/src/core/i18n`                                                                                                                                                                   |
| TD-12 | Low      | **Server defaults were written in several places (resolved).** The ports and the port range are defined once in `libs/api-contracts/src/lib/server-defaults.ts`; the contract, the database schema, the servers route, the create dialog and the settings form use them. The SQL migration keeps its literal values, and a test pins them to the constants. Before: Game port 2302 and RCON port 2310 appear in the contract, the database schema and migration, and the create dialog; the query port 27016 appears in the servers route (`MIN_QUERY_PORT`) and in `libs/dayz-config` (`DEFAULT_STEAM_QUERY_PORT`). They agree today                                                                                                                                                                                                                                                                                                                                                                                                            | `libs/api-contracts/src/lib/server.contract.ts`, `libs/database/src/lib/schema.ts`, `apps/web/src/features/server-settings/CreateServerModal.tsx`, `apps/server/src/routes/servers.ts`, `libs/dayz-config/src/lib/projection.ts`        |
| TD-13 | Medium   | **Path rules existed in four copies (resolved).** One lexical check, `findPathViolation` in `libs/api-contracts/src/lib/path-rules.ts`, serves the contract, the Steam path service and the server path check, and the launch compiler uses the same `..` segment rule. `..` is refused only as a whole segment, so `my..mods` is accepted. The server colon check stays separate because it is stricter and platform specific. Before: The contract `safePathSchema`, `SteamPathService.validateLexicalPath`, `server-path-safety.validateLexicalCandidate` and the launch compiler each check paths (length, `..`, control characters, absolute form) with slightly different code. `..` is rejected anywhere in the string, so a folder such as `my..mods` is refused by all of them                                                                                                                                                                                                                                                          | `libs/api-contracts/src/lib/server.contract.ts`, `apps/server/src/services/steam/steam-path.service.ts`, `apps/server/src/services/server/server-path-safety.ts`, `libs/dayz-config/src/lib/launch/compiler.ts`                         |
| TD-14 | Low      | **Steam constants and fallbacks (resolved).** The Steam Guard timeout and the 1, 10 and 20 GB thresholds are constants in `steam.contract.ts`. When free space cannot be measured, `getAvailableDiskSpace` returns nothing, the 1 GB guard is skipped, and diagnostics report `null` ("free space unknown"). Before: `getAvailableDiskSpace` returns a fixed 100 GB when `statfs` is unavailable, so the 1 GB check can pass without a real measurement. The 90 s Steam Guard timeout is written in the contract, the daemon and the web modal, and the 20 GB storage warning in the daemon and (with a 10 GB limit) in the settings page                                                                                                                                                                                                                                                                                                                                                                                                        | `apps/server/src/services/steam/steam-path.service.ts`, `libs/api-contracts/src/lib/steam.contract.ts`, `apps/server/src/services/steam/steam-runner.service.ts`, `apps/web/src/features/steam/components/SteamGuardChallengeModal.tsx` |
| TD-15 | Low      | **Show/Hide password toggle was too small (resolved).** The toggle inside `PasswordInput` is 24x24 px (`h-6 w-6`), the minimum target. Before: about 20x20 px (`p-0.5` around a 16 px icon)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `libs/ui/src/input/PasswordInput.tsx`                                                                                                                                                                                                   |
| TD-16 | Low      | **Type-aware linting is separate (resolved).** `pnpm lint` runs without type information, because type-aware linting about doubles a lint run. `pnpm lint:types` (`eslint.types.config.js`) runs two rules that need types, `no-deprecated` and `no-floating-promises`, as its own job on every pull request. Its first run found 12 deprecated Zod parameters and 11 unawaited calls in tests, all fixed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `eslint.types.config.js`                                                                                                                                                                                                                |
| TD-17 | Low      | **The kit tests run in child processes.** `libs/ui/vitest.config.ts` sets `pool: 'forks'`, because `guardrails.lint.spec.ts` loads ESLint (and the Nx native module) and the kit suite segfaulted in worker threads. Forks are slower. Go back to threads once the crash is gone, or move the lint spec to a project of its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `libs/ui/vitest.config.ts`                                                                                                                                                                                                              |

## 3. Server (`apps/server`)

The audit read the daemon's source (36 files, about 10,300 lines), ran its tests with coverage, checked the dependencies, and compared it with the contracts and the web app. Findings about security that are not fixed yet are kept out of this file, in a private note. **Verified** means seen when running the code, **Code** means read from the source.

**What is in good shape:** no `any`, `@ts-ignore`, TODO or `console` calls; typed errors with one envelope; atomic config writes with a backup limit (15 per file); transactions and state guards in the lifecycle service; path safety checks; and 615 tests in 37 files with 96.85% statement coverage (`steam.ts` at 83.6% and `steam-runner.service.ts` at 85.9% are the weakest).

| Area                        | Status                                                                                                                                                                                                        |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Static metrics and coverage | Done                                                                                                                                                                                                          |
| Auth, sessions, realtime    | Read in full                                                                                                                                                                                                  |
| Servers, lifecycle, config  | Read: `servers.ts` create path, the lifecycle service structure and start path, `server-dz-config.service.ts` (load, drift, revisions), `server-fs-inspector.service.ts` (install, BattlEye and result parts) |
| Mods, Steam                 | Read: the Steam runner, path service and settings route, the mods route structure and its helpers. The preset import and replace logic was read for structure only                                            |

### Findings

#### TD-SRV-001 · The server and its tests do not run after a Node upgrade until a native rebuild (resolved) · Medium

- **Verified:** with Node 26.13.1 on this machine, all 15 tests of the first database spec failed (and every other test that opens SQLite): `better_sqlite3.node` had been built for ABI 131 (Node 23), while Node 26 needs ABI 147. `pnpm rebuild better-sqlite3` fixed it (a prebuilt binary for Node 26 exists for `better-sqlite3` 12.11.1), and then 37 files and 615 tests passed. The daemon itself would not have started either.
- **Code:** `package.json` has no `engines` field and there is no `.nvmrc`, so nothing says which Node is expected or warns that a rebuild is needed. This extends TD-03.
- **Recommendation:** pin Node in `engines` and `.nvmrc`, add a start-up check that turns the native-module error into a clear message ("run `pnpm rebuild better-sqlite3`"), and add the rebuild step to [getting started](engineering/getting-started.md).
- **Resolved (server registration and data location).** Node 26 is pinned in `engines` and `.nvmrc`. `main.ts` catches a native-module load failure from `buildApp`, prints one message with the Node version and `pnpm rebuild better-sqlite3` on stderr, and exits with code 1 (`config/native-module.ts`). Getting started describes the rebuild step.

#### TD-SRV-002 · Data paths depend on the working directory (resolved) · Medium

- **Code:** the database (`manager-data/database/manager.sqlite`), the vault key (`manager-data/.vault.key`) and the config backups (`manager-data/backups/configs`) are all resolved from `process.cwd()`. Starting the daemon from another folder silently creates an empty database, a new vault key and a new `admin` seed, and the old data looks lost (and its encrypted secrets cannot be read).
- **Recommendation:** one data directory setting (`DSM_DATA_DIR`) in the validated environment, resolved once at start-up and printed in the log. The appliance layout (`manager-data` next to `app/`) makes this the default.
- **Resolved (server registration and data location).** `DSM_DATA_DIR` (default `manager-data`) is resolved to an absolute path once in `loadEnv`. The database, vault key, session key, setup file and config backups all derive from it (`config/data-dir.ts`), no data code reads `process.cwd()`, and the start-up log prints the folder. There is no data migration because no release exists.

#### TD-SRV-003 · Route files hold domain logic (resolved) · Medium

- **Code:** `servers.ts` (794 lines), `server-mods.ts` (1,010 lines) and `steam.ts` (592 lines) contain the business rules, not only the HTTP handling: port conflict and port picking, defaults read from the disk on creation, preset merge and replace planning, and settings encryption. Lifecycle, config and Steam sign-in have services, but servers, mods and Steam settings do not.
- **Impact:** the rules cannot be reused or tested without an HTTP request, and the route files are the longest in the daemon.
- **Recommendation:** move them into `ServerService`, `ModService` and `SteamSettingsService`, as the lifecycle service already does. Keep the routes to parsing, calling a service and shaping the response.
- **Decision:** no.
- **Resolved (R9).** Server, mod and Steam settings rules moved into `ServerService`, `ModService` and `SteamSettingsService` (`services/server/` and `services/steam/`). The route files parse, call a service and shape the response. Failures travel as `ServiceError` and are sent by `sendServiceFailure`.

#### TD-SRV-004 · Copied code in the daemon (resolved) · Medium

- **Code:** the same session-activity throttle (60 s) is written in `app.ts` (`isSessionActive`) and in the refresh route. There are two SSE implementations: `SseHub.subscribe` (no `reply.hijack()`, its own heartbeat) and `openEventStream` (hijacks the reply). The role check existed five times (fixed, see TD-01), and the path rules four times (TD-13).
- **Recommendation:** one session helper, one SSE writer used by both the hub and the per-client stream, and the central `requireRoot`.
- **Decision:** no.
- **Resolved (R9).** One SSE writer (`services/realtime/sse-writer.ts`) serves the hub and the per-client stream. The session activity throttle already existed once (`touchSession`); the second copy named here was not found. The role check is central (TD-01).

#### TD-SRV-005 · Two validation styles (resolved) · Low

- **Code:** handlers validate with Zod `safeParse` (35 places, some through `parseOrSendError` and some as repeated inline blocks that build the same error response). Only `auth.ts` and `health.ts` also declare a Fastify JSON schema, and only they have response schemas. Other responses are shaped by hand.
- **Recommendation:** one helper for "parse or send the error", and either Zod for request and response everywhere, or Fastify schemas generated from the contracts.
- **Decision:** no.
- **Resolved (R9).** One `parseOrSend` helper (`utils/request-parse.ts`) replaced the inline parse-and-reply blocks. Zod stays the only schema source; Fastify JSON schemas remain only in `auth` and `health`.

#### TD-SRV-006 · Expired sessions are never deleted (resolved) · Low

- **Resolved (session hardening, slice 3).** `prepareIdentity` at start and `issueSignIn` on every sign-in delete the session rows whose `expires_at` has passed (`deleteExpiredSessions`).

#### TD-SRV-007 · No `trustProxy` setting (resolved) · Medium

- **Resolved (session hardening, slice 3).** `TRUST_PROXY` is validated in the environment and passed to Fastify. The rate limit and the stored session address both use `request.ip`, and no code reads `X-Forwarded-For` by hand.

#### TD-SRV-008 · An environment variable outside the schema (resolved) · Low

- **Code:** `config-atomic-writer.ts` reads `process.env.DSM_BACKUP_DIR`. It is not in `envSchema`, so it is not validated and not documented (see TD-SRV-002).
- **Recommendation:** move it into the schema, or drop it for the data directory setting.
- **Resolved (server registration and data location).** `DSM_BACKUP_DIR` and `DATABASE_PATH` are removed in favor of `DSM_DATA_DIR`. `loadEnv` fails at start with a message that names `DSM_DATA_DIR` when either is set.

#### TD-SRV-009 · Silent error handling and blocking calls (resolved) · Low

- **Code:** 33 `catch` blocks are empty or only swallow the error (for example when a kill signal fails). Some are right (a process that already exited), but each deserves a one-line reason or a log entry. Synchronous file calls (`existsSync`, `statSync`, `readdirSync`, `statfsSync`) run inside request handlers, 17 in the Steam runner and 14 in the Steam path service, and block the event loop while they run. On a local admin tool this is minor.
- **Recommendation:** review each empty `catch`, log at `debug` where it is deliberate, and use the promise-based `fs` API in request paths.
- **Decision:** no.
- **Resolved (R9).** Every swallowing `catch` has a one-line reason. The synchronous file calls in the Steam path service, the Steam runner and the session folder helper use the promise-based `fs` API.

#### TD-SRV-010 · No log entry for failed sign-ins and rate-limit hits (resolved) · Low

- **Code:** a wrong password, an unknown user and a `429` leave no log line. An operator cannot see that someone is guessing passwords.
- **Recommendation:** log failed sign-ins (user name, IP, reason) at `warn`, and later write them to the audit trail.
- **Decision:** no.
- **Resolved (R9).** A failed sign-in and a rate-limit hit write a `warn` line (event, address, reason; the typed name is cut at 100 characters). No password, token or hash is logged. Since `DSM-00422` failed sign-ins are also in the audit log. Rate-limit hits are only in the server log.

#### TD-SRV-011 · Dependency advisories in `fast-uri` (resolved) · Low

- **Verified:** `pnpm audit --prod` reports four advisories (two moderate, two low) in `fast-uri`, a transitive dependency of Fastify through `ajv`. All are fixed in `fast-uri` 3.1.9 or later.
- **Recommendation:** add a `pnpm-workspace.yaml` override for `fast-uri`, as is done for `undici`, until Fastify updates.
- **Decision:** no.
- **Resolved (R9).** `pnpm-workspace.yaml` overrides `fast-uri@<3.1.9` to 3.1.9. `pnpm audit --prod` reports no `fast-uri` advisory.

#### TD-SRV-012 · Password hashes carry no parameters (resolved) · Low

- **Code:** a hash is stored as `salt:hex` (scrypt with its default cost, 64-byte key). The format has no version or cost, so raising the cost later needs a format change and a rehash on the next sign-in.
- **Recommendation:** store `scrypt$N$r$p$salt$hash` and rehash after a successful sign-in when the cost is out of date.
- **Decision:** no.
- **Resolved (R9).** New hashes use `scrypt$N$r$p$salt$hash`. Old `salt:hex` hashes still verify and are replaced after the next successful sign-in. Malformed hashes fail the check and never throw.

#### TD-SRV-013 · A `GET` request writes to the database (resolved) · Medium

- **Code:** `GET /servers/:id/config/server-dz` calls `ServerDzConfigService.load`, which calls `recordExternalDriftIfNeeded`. When the file on disk differs from the last stored revision, the read inserts a new revision with the source `external` and also overwrites the server's `queryPort` and `maxPlayers` with the values found in the file (unless the query port collides with another server). So opening the editor page changes stored data.
- **Impact:** a safe-looking read has side effects, concurrent opens can race on the revision list, and the stored port can change without a visible save. The behavior itself (keeping the database in step with a file edited outside Aegis) is intended.
- **Recommendation:** keep the behavior but make it explicit: a `POST .../config/server-dz/sync` that the page calls first, or a file check at server start and at save, and keep `GET` free of writes.
- **Resolved (server registration and data location).** `GET` is read-only. `POST /servers/:id/config/server-dz/sync` records the external revision and updates `queryPort` and `maxPlayers` (`ServerDzConfigService.sync`); the editor page calls it first. The same check runs before a server starts and before a config save. Parallel syncs insert one revision (immediate transaction).

#### TD-SRV-014 · `server-fs-inspector.service.ts`: repeated status objects and a probe that writes (resolved) · Low

- **Code:** the 914-line file builds each path status by hand: 28 object literals with `configuredPath`, and eight near-identical early returns that repeat the same nine fields (`executableRunnable: false` and the others). A small builder for "status plus issue" would cut the file by a large part. The code `INSTALL_DIR_MISSING` is also used for "lacks read or traverse permissions", which is a different problem.
- **Code:** the path check is a `POST` that writes a probe file (`.dsm_fs_probe_<uuid>.tmp`) into the profile and BattlEye folders and removes it. A crash between the write and the delete leaves the file in the game folder. `inspect()` also reads `process.platform` directly instead of taking it as an input.
- **Recommendation:** one builder for status and issue, a dedicated code for the permission case, the platform as a parameter, and a note in the response that the check writes a probe.
- **Decision:** no.
- **Resolved (R9).** `reportPath` and `reportExecutable` build the path statuses. The permission problem has its own code, `INSTALL_DIR_NOT_READABLE`. `inspect` takes the platform as an input. The response carries `writesProbeFile: true`, the path-check UI says the check writes a probe file, and a stale probe file is removed at the next check.

#### TD-SRV-015 · Steam settings start with guessed paths (resolved) · Low

- **Code:** migration `0004` stores defaults at database boot that look configured: `C:\steamcmd\steamcmd.exe`, `C:\DayZServer\steamapps\workshop` and `C:\DayZServer\steamapps` on Windows, and `/usr/games/steamcmd`, `/var/dayz/workshop` and `/var/dayz/steamapps` on Linux. Nothing checks them until the operator runs diagnostics. The backlog already plans a "not configured" state (`DSM-00340` to `DSM-00342`).
- **Recommendation:** store no path until the operator or the auto-detection sets one, as the backlog item says.
- **Decision:** no.
- **Resolved.** The three paths are nullable. Migration `0016` clears the guesses (on an existing database only when the guessed path does not exist on disk), the fallback row creation stores no path, and the Steam settings page shows "Not configured" for each unset path. Clear session, Login and diagnostics refuse with `409 INVALID_STEAMCMD_PATH` while the SteamCMD path is unset, and SteamCMD never runs in the Aegis working directory.

#### TD-SRV-016 · The "no non-null assertion" rule is not enforced (resolved) · Low

- **Code:** the conventions say no `!`, but lint uses `tseslint.configs.recommended`, which does not include `no-non-null-assertion`. There are 4 in the daemon (`server-mods.ts` lines 552, 656 and 862, `steam.ts` line 98) and 3 more in the web and libraries.
- **Recommendation:** turn on `@typescript-eslint/no-non-null-assertion` as an error and replace the seven uses with a check or a typed helper.
- **Decision:** no.
- **Resolved (R9).** `@typescript-eslint/no-non-null-assertion` is an error for production code (spec, test, fixture and story files are exempt). The production uses are replaced with checks.

#### TD-SRV-017 · `positionAt` is written twice (resolved) · Low

- **Resolved (R6):** `libs/dayz-config` exports `DiagnosticSink`, and `server-dz-config.service.ts` builds its diagnostics with it. The local `positionAt` is removed.

- **Code:** `server-dz-config.service.ts` has its own `positionAt` (offset to line and column), and `libs/dayz-config` has the same logic in `DiagnosticSink.position`.
- **Recommendation:** export one helper from `libs/dayz-config`.
- **Decision:** no.

#### TD-SRV-018 · Usernames are case-sensitive and not unique ignoring case (resolved) · Low

- **Code:** `users.username` is `UNIQUE` as typed, and sign-in matched it exactly, so `Admin` did not sign in the account `admin`. Emails already ignored case. The sign-in field also let a phone keyboard capitalize the first letter.
- **Recommendation:** match usernames ignoring case.
- **Decision (product owner, 2026-12-10):** yes, ignore case.
- **Resolved.** Sign-in and root creation compare usernames ignoring ASCII case, and the sign-in field turns off auto-capitalization. The database constraint is unchanged, so a future way to add accounts must check the name the same way.

#### TD-SRV-019 · `steam-runner.service.ts` is over the file size limit (resolved) · Low

- **Code:** `apps/server/src/services/steam/steam-runner.service.ts` has 536 lines on `master`, 566 after the Steam sign-in follow-ups and 527 after the unset Steam paths change (`DSM-00340`), over the 400-line limit. It holds the path checks, the diagnostics probe, the sign-in and the Steam Guard challenge lifecycle in one class.
- **Recommendation:** split the challenge lifecycle and the diagnostics probe into their own modules.
- **Decision:** no.
- **Resolved.** The class now has 393 lines. The challenge lifecycle moved to `steam-challenge.ts` (135 lines, `SteamChallengeRegistry`), the probe arguments, output parsing and failure text to `steam-probe.ts` (39 lines) and the password getter to `steam-password.ts` (17 lines). No behaviour change.

#### TD-SRV-020 · On Linux, a Windows-style Workshop or working folder resolves inside the Aegis working directory (resolved) · Low

- **Code:** `validateLexicalPath` (`apps/server/src/services/steam/steam-path.service.ts:37`) accepts both Windows and POSIX absolute paths. On Linux a value such as `C:\dayz` passes, `path.resolve` puts it under the Aegis working directory, the write probe runs there, and diagnostics reports the free space of that volume. Only an admin can set the path.
- **Recommendation:** check the path with the host platform's `path.isAbsolute`, as `requireSteamCmdPath` (`steamcmd-paths.ts`) does.
- **Decision:** no.
- **Resolved.** `validateLexicalPath` now uses `isHostAbsolutePath` with `process.platform` read at call time. A drive or UNC path on Linux fails with `STORAGE_PATH_INVALID` and "Path must be an absolute path for this host (Linux)."; no probe is written and no free space is read. The probe and free-space read use the trimmed path. A stored foreign path is not migrated; its free space and capacity read as unknown.

#### TD-SRV-021 · PATCH stores Steam paths with surrounding whitespace (resolved) · Low

- **Code:** `PATCH /api/v1/settings/steam` stored the three Steam paths untrimmed. The contract already rejects an ASCII leading space, so only a trailing space or Unicode leading whitespace got through. A trailing space was stored and spawned as it was, so the file started could differ from the file checked. Unicode leading whitespace was stored and `requireSteamCmdPath` then refused it with `409 INVALID_STEAMCMD_PATH`. Only a direct API client can store such a value; the web trims every path before it sends it.
- **Recommendation:** trim the three paths in the contract and in the readers.
- **Decision:** yes (2026-12-09), trim and do not refuse.
- **Resolved.** The three update fields use `z.string().trim().pipe(safePathSchema)`, so a value is stored and returned trimmed and a whitespace-only value is a 400 with `fieldErrors`. `requireSteamCmdPath` returns the trimmed value and `steamCmdWorkingDir` trims the meta path, so a row already stored with a trailing space also starts the file that was checked. Limit: the capacity getters (`getVolumeCapacity`, `getAvailableDiskSpace`) and the diagnostics log line (`steam-runner.service.ts:74`) still use the raw stored value, so such an old row can show a wrong free-space figure on Linux and a log line with the space; spawn and validation are not affected. Server install, profile and mission paths keep `safePathSchema` untrimmed. No migration.

#### TD-SRV-022 · Diagnostics reports the Valve CM network as failed when no connection was tried (resolved) · Low

- **Code:** when the SteamCMD binary is missing or invalid, diagnostics returns early with `connectionSuccess: false` and starts no process. The modal then shows "Valve CM Network: Connection Failed", although no connection was tried.
- **Recommendation:** report the network check as not run in that case, and show "Not checked" in the modal.
- **Decision:** not checked is `null`; it covers an invalid binary, a refused probe and a process that never started.
- **Resolved.** `connectionSuccess` is `boolean | null` (`z.boolean().nullable()`). The runner sets it to `true` or `false` only after the probe process resolves and leaves `null` otherwise; `success` stays `false`. The modal shows `null` as a neutral "Not checked" card. A process that ran and failed, timed out or was killed still gives `false`. `steam-settings.service` treats `null` as not connected.

#### TD-SRV-023 · Sign-in with phone approval showed no dialog and failed after 30 s (resolved) · Medium

- **Code:** the driver read SteamCMD over a pipe. On Windows SteamCMD holds piped output back until it exits, so the request to approve the sign-in arrived too late. The driver also looked for text that SteamCMD does not print, and stopped SteamCMD after 30 s.
- **Decision (product owner):** all three cases must work: no Steam Guard, an email code, and approval on the phone.
- **Resolved.** On Windows the driver runs SteamCMD in a virtual console (`node-pty`), matches the real request text, and waits 90 s. Verified 2026-12-10 with a real account: the dialog appeared and the sign-in finished after approval on the phone.

#### TD-SRV-024 · Secret removal from Steam failure reasons only matches the whole password (resolved) · Low

- **Code:** `redact` in `apps/server/src/services/steam/steamcmd-signin.ts` removes only exact whole-password matches. A failure reason taken from `ERROR (<reason>)` or `FAILED (<reason>)` stops at the first `)`, so a password that contains `)` could leave a prefix of itself in the reason. A Steam Guard code is not redacted from a reason at all. A live test on 2026-12-08 showed that SteamCMD does not echo the code or the password into `console_log.txt`, so this has not been seen.
- **Recommendation:** mask everything inside the brackets of a failure reason, or send only the SteamCMD reason keyword.
- **Decision:** allow-list.
- **Resolved.** The reason of an `ERROR (...)` or `FAILED (...)` line is one of a fixed list of SteamCMD reasons; any other text becomes `SteamCMD reported a sign-in error`. The driver redacts the password and every Steam Guard code written to standard input from the logs and the result output. Only `Rate Limit Exceeded`, `Account Disabled` and `No cached credentials and @NoPromptForPassword is set` are observed or covered by specs; the other six list names are not verified against real SteamCMD output. A real reason missing from the list shows the generic text (no leak, less detail), and the list grows from live runs.

#### TD-SRV-025 · The DayZ process inherits every environment variable of Aegis (resolved) · Medium

- **Code:** `spawn` in `libs/platform/src/lib/process/base-process-manager.ts` passes `process.env` to the DayZ server. When `SESSION_SECRET`, `STEAM_VAULT_KEY`, `DSM_VAULT_KEY` or `DSM_ADMIN_PASSWORD` are set as variables, the server and every mod it loads can read them. SteamCMD already gets a stripped copy.
- **Recommendation:** strip the Aegis secrets before the DayZ start, the same way as for SteamCMD.
- **Decision:** no.
- **Resolved (2026-12-26):** the DayZ start uses the same stripped environment as SteamCMD (`childProcessEnv` in `libs/platform`).

#### TD-SRV-026 · RCON settings saved while the server runs break Stop and Restart (resolved) · Medium

- **Code:** BattlEye reads its config only at start. After a port or password change saved during a run, `shutdownNow` in `apps/server/src/services/server/server-lifecycle.service.ts` signs in with values the server has not loaded, so a graceful Stop or Restart fails until the next start.
- **Recommendation:** keep the values used at start for the running server, or block the change while it runs.
- **Resolved (2026-12-26):** checked, no code change. Saving RCON settings is refused with `SERVER_RUNNING_CONFIG_LOCKED` while the server is not stopped. Hand edits of the BattlEye cfg outside Aegis were not tested.

#### TD-SRV-029 · The ADM parser does not read the global chat format (resolved) · Low

- **Verified:** a real ADM log writes `[Chat - Global]("name"(id=…)): text`; `CHAT_LINE` in `services/logs/server-adm-line-parser.ts` expects `Chat("name"(id=…)): text`. The format may come from a mod.
- **Impact:** such chat lines are probably missing from the ADM events view.
- **Recommendation:** accept both forms and add a test.
- **Resolved (2026-12-26):** the parser reads `[Chat - <channel>]` lines.

#### TD-SRV-030 · Suspected: a quote in a player name can fake ADM events · Low

- **Suspected:** the ADM parser ends a player name at the first `"`. It is not known whether DayZ allows a quote in a name. Confirm on a real server.
- **Impact:** if it does, a crafted name could draw a false map pin or death event for another player. Display only.
- **Recommendation:** if confirmed, anchor the name on the last `"(id=` of the line, but not on chat lines: the player writes the text after the id and could forge the uid there.

#### TD-SRV-031 · SteamCMD mod and update features are only partly verified on a real host · Medium

- **Verified on a real Windows host (2026-12-22, DayZ server stopped):** the Workshop download of one mod with the progress lines (signing in, downloading, verifying), the NTFS junction create and unlink, the `.bikey` copy and its removal through the ledger (other keys untouched), the single-flight refusals (`TASK_CONCURRENCY_CONFLICT`, 409 with a red toast) for a second SteamCMD task and for a mod toggle or delete during a download, the removal of the Workshop cache after a finished task, the `+app_info_print` latest-build check, and `+app_update` with `validate` (Verify server files: build 27117878 to 27258642, `serverDZ.cfg` byte-identical). The live run found one defect, fixed in the same change: the mods table kept a stale row after a task ended (wrong query key in the realtime handler).
- **Code, still not tried on a real host:** the guided SteamCMD install and the `swapDirectory` rename on a busy folder, the Steam Guard challenge, `+app_update` without `validate` (Update server), cancel from the header, the custom branch and branch password path, and everything on Linux (symlink link step, lower-case normalization of Workshop content, the `chmod` of the extracted binary). These were built and tested against fakes and sample output only.
- **Impact:** a wrong parser pattern shows as a task with no progress or a wrong result. A wrong link step can leave a mod folder missing.
- **Recommendation:** run each remaining flow once on a real Windows host and a real Linux host, with the DayZ server stopped, and fix the parsers from the real output. The related backlog items keep their status until then (`DSM-00133`, `DSM-00159`, `DSM-00334` to `DSM-00347`, `DSM-00371` to `DSM-00379`).
- **Decision:** no.

#### TD-SRV-032 · Automated coverage of the SteamCMD branch is below the 100% rule for changed lines (resolved) · Medium

- **Verified:** the checks gate run on branch `feature/steamcmd-mods-and-updates` measured about 54% coverage of the changed lines. The rule is 100% of changed lines and 80% overall ([testing](engineering/testing.md)). The milestone pull requests for the task registry, the SteamCMD session, mod linking, mod download and server updates merged without it.
- **Impact:** the new code was only partly protected against regressions, and the gate did not pass for these files.
- **Resolved.** The specs now cover 100% of the 1380 changed lines of the branch, and overall coverage is 99.6%. A few unreachable defensive guards are marked `v8 ignore`. The Linux-only `chmod` block in `steam-install.service.ts` is excluded from coverage because it cannot run on a Windows host.

#### TD-SRV-033 · `pnpm lint:types` runs out of memory on whole-repository runs on the dev host (resolved) · Low

- **Verified:** a whole-repository `pnpm lint:types` run ends with an out-of-memory error on the dev host.
- **Impact:** the type-aware lint rules do not run across the repository in one pass, so a violation in an unchecked project can stay hidden.
- **Workaround, verified:** `NODE_OPTIONS=--max-old-space-size=12288 pnpm lint:types` completes on the dev host in about two minutes. The command is in [testing](engineering/testing.md).
- **Recommendation:** set the larger heap in the `lint:types` script or in CI.
- **Decision:** no.
- **Resolved (2026-12-26):** `lint:types` runs ESLint with a 12 GB heap.

#### TD-SRV-034 · Known limits of the SteamCMD features · Low

- **Branch password on the command line.** A custom branch password is passed to SteamCMD as `-betapassword <password>`. SteamCMD has no standard input option for it, so any local user can read it in the process list while an update runs. The output is redacted, and the process list is not. The code comments this at `server-update.service.ts`.
- **Restore note on a runner failure.** When the SteamCMD runner throws during `app_update`, `serverDZ.cfg` is restored in a `finally` block, but the failure message does not say so. The note `serverDZ.cfg was changed by the update and has been restored.` is added only on the paths that return or throw after the run.
- **English-only reasons.** Several strings built on the server reach the user untranslated: the update-status reason `SteamCMD is busy; the latest build is not known yet.`, the task messages and several service errors. Error codes are translated, these reasons are not.
- **Recommendation:** for the first, accept the exposure and document it for operators, or run the update from a one-off script file. For the second, add the note to the runner failure. For the third, send a code with `params` and translate it in the web app.
- **Decision:** no.

#### TD-SRV-035 · Sonar: `NaN` instead of `Number.NaN` in the SteamCMD parser (resolved) · Low

- **Code (Sonar `typescript:S7773`, open 2026-12-26):** `parseAppManifestAcf` in `apps/server/src/services/steam/steamcmd-output-parser.ts` (line 117) uses the global `NaN`. No effect on behavior.
- **Recommendation:** use `Number.NaN`.
- **Decision:** no.
- **Resolved (2026-12-26):** uses `Number.NaN`.

#### TD-SRV-036 · `pnpm start` shows a blank page from an IDE terminal on Windows (resolved) · Medium

- **Verified (2026-12-26, both builds reached through `scripts/start.ts`):** with `NX_WORKSPACE_ROOT_PATH` set to a lowercase drive letter (`d:\...`), Vite runs from `d:\`, loads React twice and serves a blank page with `Invalid hook call`. The root error fallback fails the same way. Font requests use a raw `D:/...` path and get HTML. Setting the variable to the uppercase path fixes the page.
- **Cause:** `scripts/start.ts` uppercases the drive letter of its own folder, but the Nx process takes the workspace root from the inherited variable. `TD-UI-001` is the same cause in Storybook.
- **Recommendation:** in `start`, apply `upperDrive` to `NX_WORKSPACE_ROOT_PATH` (or delete it) and add a test.
- **Decision:** no.
- **Resolved (2026-12-26):** `start` uppercases an inherited `NX_WORKSPACE_ROOT_PATH`. Checked live from an IDE terminal. `start:web` and `start:server` call Nx directly and are not covered.

#### TD-SRV-037 · Workshop downloads land in a nested `steamapps/workshop` folder (resolved) · Low

- **Verified (2026-12-26, one real Windows host):** with the Workshop Staging Path `...\Steam\steamapps\workshop`, the mod links point into `...\steamapps\workshop\steamapps\workshop\content\221100`. `mod-sync.service.ts` passes the path to SteamCMD as `+force_install_dir`, and SteamCMD adds `steamapps/workshop` itself.
- **Impact:** the mods work. The Steam client's own downloads are not reused, so disk space is used twice, and the field hint does not say so.
- **To verify:** whether the default or detected path has this shape, or the operator typed it.
- **Recommendation:** pass the parent of a path that already ends in `steamapps/workshop`, with a migration of existing links, or state the resulting folder in the field hint.
- **Decision:** no.
- **Resolved (2026-12-26):** the logic is unchanged, so existing links keep working. The field hint and example now say that SteamCMD downloads into `steamapps/workshop` inside the folder.

#### TD-SRV-038 · Known limits of the Windows service · Low

- **Verified (2026-12-29, one real Windows 11 host, `DSM-00273`):** install as LocalSystem, with only Administrators and SYSTEM left on a file that a normal user had an entry on; DayZ in session 0, joinable from the game; DayZ keeps its pid over stop, start and upgrade and is re-adopted; restart while DayZ is starting and stopping; restart by Windows 10 s after a forced end of `node`; start at a reboot before anyone signs in (the DayZ server then shows as exited while offline); uninstall with DayZ running; re-adoption by a console start; reinstall without a reboot.
- **A stop within the 10 s after a crash does not stick (verified):** Windows has already scheduled the restart. `stopwait` reports that the service is already stopped, and it starts 10 s later.
- **A taken port restarts the service without limit (verified):** 74 times in 9 minutes while a console Aegis held port 5000.
- **SteamCMD under LocalSystem:** only sign-in and a mod link run were seen. No full update was observed.
- **Code:** a DayZ exit under the service has no exit code. An item with its own entry for a user could still get a link after the second link check of install, and `icacls /T` would follow it. `wrapper.log` of WinSW does not rotate. Install adds no firewall rule.
- **Recommendation:** check a full SteamCMD update under the service. Consider a limit or a growing delay for the restarts.
- **Decision:** no.

## 4. Web app (`apps/web`)

The audit ran the 87 test files (874 tests, 96.12% statement coverage), read the structure and the main flows of the source (147 files, about 16,300 lines), and then drove the running app with Playwright against a scratch database: sign-in (wrong and right password), all 18 routes at 1440 and 390 px, creating and saving a server with good and bad input, the `serverDZ.cfg` editor and its unsaved-changes guard, a mod add with bad and good input and a double click, the profile password form, the Steam settings and diagnostics, the notification bell, the help modal, the theme, sign-out, and a run with the API server stopped. **Verified** means seen in the running app, **Code** means read from the source.

**What is in good shape:** no `any`, `@ts-ignore` or TODO; the feedback contract holds in every flow tested (red toast plus inline message and focus on a server error, green toast on success, one request on a double click); no console errors on any signed-in page; every button and input has a name; no horizontal overflow at 390 px on the eight pages tested; the unsaved-changes guard focuses "Keep editing"; and a failed save kept the typed values, so the retry worked once the server was back.

| Area                         | Status                                                                                                            |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| Static metrics and coverage  | Done                                                                                                              |
| Routing, shell, auth         | Verified in the app, source read                                                                                  |
| Server settings, config      | Verified in the app, source read for structure                                                                    |
| Mods                         | Add, toggle, sort and offline retry verified. Import, export, Workshop search and update check were not exercised |
| Steam, profile               | Settings, diagnostics and password form verified. The Steam Guard challenge was not exercised (needs SteamCMD)    |
| Dashboard, placeholder pages | Verified (placeholders show "Planned feature")                                                                    |
| Not covered                  | Maintenance page actions (start, stop, restart need a real server process), multi-operator and multi-tab behavior |

### Findings

#### TD-WEB-001 · An unknown URL shows a blank page (resolved) · High

- **Verified:** opening `/no-such-page` renders nothing: no header, no menu, no message. The console warns that `notFoundComponent` is not configured.
- **Code:** `router.tsx` sets an `errorComponent` and `defaultErrorComponent`, but no `notFoundComponent` or `defaultNotFoundComponent`.
- **Recommendation:** a not-found page inside the shell (with a link to the dashboard) for signed-in users, and a redirect to sign-in for signed-out users.
- **Resolved (app shell fixes).** The root route has a `notFoundComponent`. A signed-in user sees the "Page not found" error page inside the shell, with a "Back to dashboard" button. A signed-out user goes to sign-in.

#### TD-WEB-002 · Every page has the same browser tab title (resolved) · Medium

- **Verified:** all 18 routes show "Aegis Console — DayZ Server Manager". A tab, the history list and a screen reader cannot tell the pages apart (WCAG 2.4.2).
- **Recommendation:** set the title from the route (`ROUTE_BREADCRUMBS` already holds the labels), for example "Mods · Audit Server · Aegis".
- **Resolved (app shell fixes).** `useDocumentTitle` sets `<page> · <server> · Aegis` from the breadcrumb label. Appliance and user pages omit the server name.

#### TD-WEB-003 · Pages without a registered server have no heading (resolved) · Medium

- **Verified:** `/settings/server`, `/mods` and `/maintenance` show "No DayZ Servers Registered" with no `h1` (the dashboard has one). The empty state is an `h3`, so the page has no top-level heading.
- **Recommendation:** keep the page `h1` in the empty state, or let the empty state use `h1` through its `titleAs` prop.
- **Resolved (app shell fixes).** Each page renders its `h1` above the empty state, and the empty state title is an `h2`.

#### TD-WEB-004 · A server can be registered with an install path that does not exist (resolved) · Medium

- **Verified:** creating a server with `C:\definitely\not\here` succeeded with the green toast "Server Created". The settings page then showed the error "Installation directory does not exist on the host" from the config card.
- **Code:** the create route checks the path text (no `..`, absolute) and reads defaults from the disk if it can, but does not require the folder to exist. The "Validate paths" button is separate and optional. `DSM-00123` says "register servers, validate paths".
- **Decision (product owner):** creation is allowed with a warning when the install path does not exist or has no server executable. The warning toast and a status on the server tell the operator, so a server can be prepared before its files exist (the clean-install wizard `DSM-00146` needs that).
- **Resolved (server registration and data location).** `POST /servers` still succeeds and returns `warnings` (`INSTALL_PATH_MISSING`, `SERVER_EXECUTABLE_MISSING`). The web app shows the green toast and one amber warning toast. No new server status is added: the config card already shows the path problem. A relative install path is refused with 400.

#### TD-WEB-005 · The config card keeps a stale error after the path is fixed (resolved) · Medium

- **Verified:** after saving a corrected install path, the `serverDZ.cfg` card kept showing "Installation directory does not exist on the host" until the page was reloaded.
- **Code:** the server save (`ServerSettingsView.tsx`, lines 525 to 579) updates only `serverQueryKeys.list()` and `.detail()`. The config query (`serverConfigQueryKeys.server(serverId)`) is not invalidated.
- **Recommendation:** invalidate the config query when a path, port or name changes. A shared "server changed" helper would avoid missing one.
- **Decision:** no.
- **Resolved (data freshness and errors).** A saved server now reloads the list, the detail and every `serverDZ.cfg` query through one shared step (`invalidateServerChanged`), so the config card no longer keeps a stale error.

#### TD-WEB-006 · Modals do not move focus into the dialog (resolved) · Medium

- **Verified:** after "Add Mod" opens its dialog, `document.activeElement` is still the "Add Mod" button behind it. Tab stays inside the dialog (0 escapes in 40 presses), Escape closes it and returns focus to the button, so only the initial focus is missing. A screen-reader user hears nothing from the dialog.
- **Code:** `useModalDialog` traps Tab and restores focus but never focuses the dialog or its first field. This belongs with TD-UI-042 (one modal system).
- **Recommendation:** focus the dialog heading or the first field when it opens.
- **Decision:** no.
- **Resolved (overlays, part A).** `Modal` focuses the first form control, else the first action, else the dialog, and returns focus to the opener on unmount.

#### TD-WEB-007 · The header search box is not a control (resolved) · Medium

- **Verified:** the "Search anything... ⌘K" box in the header is a `span` inside a `div`. It has no input, cannot be focused, and Ctrl+K does nothing.
- **Impact:** it looks like search and keyboard shortcut hints promise it. The design system document lists global search as an open question.
- **Recommendation:** remove it until search exists, or build it.
- **Resolved (app shell fixes).** The search box is removed. Global search returns as its own feature.

#### TD-WEB-008 · Connection loss is shown as a raw message, and the state is invisible (resolved) · Medium

- **Verified:** with the API stopped, adding a mod showed the red toast "Failed to Add Local Mod: HTTP request failed with status 502" (the status comes from the dev proxy; production, on one origin, was not tested). The dialog stayed open with the typed values, and a retry worked when the server was back. Nothing on the page said the connection was lost, even though the app knows (`RealtimeProvider` tracks `connecting`, `open`, `reconnecting` and `closed`).
- **Recommendation:** map network failures to a readable message ("Cannot reach the Aegis server"), and show the realtime state in the header when it is not `open`.
- **Decision:** no.
- **Resolved (data freshness and errors).** Network failures, timeouts and 502, 503 or 504 answers without an Aegis error code show "Connection problem" with a readable text. The header shows "Reconnecting…" or "Connection lost" after 2 seconds, and one green toast says "Connection restored".

#### TD-WEB-009 · Error messages that do not match the cause (resolved) · Low

- **Verified:** saving the Steam settings with a relative path shows the inline message "Path must be an absolute filesystem path." and the red toast "The provided storage path is invalid or contains forbidden traversal sequences." The toast text belongs to the error code `STORAGE_PATH_INVALID`, which covers several different problems.
- **Recommendation:** use the specific server message as the toast description when the code is generic.
- **Decision:** no.
- **Resolved (data freshness and errors).** For the four path and storage codes the toast description is the server message, so the toast and the inline text agree. An `ApiError` with no message never shows "HTTP request failed".

#### TD-WEB-010 · Very large view components (resolved) · Medium

- **Code:** `ModsView.tsx` (1,007 lines), `SteamSettingsView.tsx` (948), `AddModModal.tsx` (841), `ServerSettingsView.tsx` (746) and `ImportModsModal.tsx` (648) each mix data fetching, form state, validation rules and markup. The largest have the lowest coverage (`SteamSettingsView` 88.8%, `ModsView` 89.5%, `AddModModal` 90.3% statements).
- **Resolved (R11 parts B and C).** The five views are split into data hooks, form hooks and presentational parts. The largest production file is 309 lines (`mods.table-columns.tsx`); `SteamSettingsView` is 60 lines and `ServerSettingsView` 126.
- **Recommendation:** split each into a data hook, a form hook and presentational parts, as `server-config` already does (`useConfigEditSession`, `ServerConfigCard`).
- **Decision:** no.

#### TD-WEB-011 · Dashboard shows internals (resolved) · Low

- **Verified:** the dashboard shows "Role: admin", the session user id (a UUID) and the backend uptime in raw form. It is the `Partial` dashboard in the feature map, and these two cards read like debug output.
- **Recommendation:** replace them when the server overview (`DSM-00184`) is built, and until then remove the user id.
- **Resolved (app shell fixes).** The user id is removed and the uptime is a duration (`formatUptime`). `DSM-00184` later replaced both cards with the server header.

#### TD-WEB-012 · Small conventions (resolved) · Low

- **Code:** two non-null assertions in `ImportModsModal.tsx` (resolved before the R11 part B split; the file has none, see TD-SRV-016). `session-storage.driver.ts` logs "Failed to set" in its `remove` function (copy of the set message). Four mutations in `profile.mutations.ts` have no `onError` in the hook (the call sites handle errors, as the profile form showed).
- **Recommendation:** fix the lint rule, the log text, and keep one place for error handling per mutation.
- **Decision:** no.
- **Resolved (R11 part C).** The `remove` log text of `session-storage.driver.ts` is correct. Each of the four profile mutations handles its error in one place, at its call site (the form cards need `reportServerErrors`); `profile.mutations.ts` states this.

#### TD-WEB-013 · Unhandled promises and three accessibility findings reported by Sonar (resolved) · Medium

- **Code (Sonar, 26 issues, about 2 h 10 min):** 23 calls start a promise and ignore it: 17 `queryClient.invalidateQueries(...)` in `onSuccess` handlers (`ModsView`, `AddModModal`, `EditModModal`, `ImportModsModal`, `profile.mutations`, `CreateServerModal`, `ServerSettingsView`, `SteamSettingsView`, `useSteamAuthChallenge`), 5 `navigate(...)` calls (`useActiveServer`, `ServerSettingsView`) and one `router.invalidate()` in `App.tsx`. All run after the action has already succeeded. Three more issues are accessibility rules: a `<label>` without text in `ImportModsModal.tsx`, a non-native interactive `<div>` in `libs/ui/src/input/Input.tsx`, and `tabIndex` on a non-interactive element in `libs/ui/src/log-viewer/LogViewer.tsx`.
- **Recommendation:** mark the 23 calls with `void`, because a failed refetch already shows through the query state and awaiting would keep the mutation busy longer. Handle each accessibility finding by its own cause. Consider the ESLint rule `@typescript-eslint/no-floating-promises` with `void` allowed, so lint catches new cases.
- **Decision:** no (the lint rule needs a yes).
- **Resolved (pull request #103).** The calls are marked with `void` and the three accessibility findings are fixed. The lint rule moved to `TD-16`, whose trial found no floating promise left.

#### TD-WEB-014 · A failed data load shows no error toast (resolved) · Medium

- **Verified (product owner, 2026-12-01):** with the API stopped, navigating through the side menu fills the browser console with 502 errors (`/servers`, `/health`, `/realtime/ticket`), and the app shows no red toast. Pages show an empty or loading state, so the operator cannot tell a lost connection from an empty server list.
- **Code:** `core/query/query-client.ts` has no global `QueryCache` error handler. Only mutations toast their errors. Queries report errors through their own state, and several views ignore it. This is the other half of TD-WEB-008 (which covers the message text and the header state).
- **Impact:** breaks the user-feedback rule that every failure gives a red toast, for loads as well as saves.
- **Recommendation:** one global handler for query errors: a single red toast per outage, not one per failed request (de-duplicated by cause, for example a stable toast id), with the readable message from TD-WEB-008. Background polling (health, realtime ticket) must not toast on every retry. Decide together with TD-WEB-008.
- **Decision:** no.
- **Resolved (data freshness and errors).** A global query error handler toasts failed loads: one toast per outage, one per distinct message per minute, none for 401, cancelled queries or queries that opt out with `meta.suppressErrorToast`.

#### TD-WEB-015 · The side menu shows server pages when no server is available (resolved) · Medium

- **Verified (product owner, 2026-12-01):** the server selector shows "No server registered", and the menu still lists the server pages (Players, Mods, Maintenance, Server logs, Server settings). The operator cannot tell which server "Mods" or "Maintenance" refers to. The same screen appears when no server exists and when the server list could not be loaded, and the two cases look identical.
- **Code:** `Sidebar.tsx` chooses the menu sections only by route scope (`getNavigationScope`). `activeServer` decides the link search parameter and nothing else. `ServerSelector.tsx` prints "No server registered" when `activeServer` is empty, including after a failed load.
- **Impact:** the menu leads to pages that can only show an empty state, and the operator gets no hint what is wrong.
- **Recommendation:** when there is no active server, show only what works without one (Dashboard, the appliance settings, the profile) and keep the server pages visible but disabled, or hide them, with one line that says why ("Register a server to use these pages" or "Could not load servers"). Separate the "none registered" and "could not load" texts in the selector. Needs a product decision on disabled versus hidden.
- **Decision:** disabled, not hidden. With no active server the server pages are inert (`aria-disabled`, not links) and share one reason line. Server settings stays a link, because it is where a server is registered. Dashboard, the appliance settings and the profile are unchanged. Two texts: "No server registered" / "Register a server to use these pages" when the list is empty, and "Could not load servers" / a load-failed reason when the load failed. While loading, or when an active server exists (also after a failed refetch), every item is a link.
- **Resolved.** `navigation.config.ts` marks the server pages with `requiresServer`. `Sidebar.tsx` renders them inert with the reason, and `ServerSelector.tsx` separates the two texts.

#### TD-WEB-016 · A response that fails schema validation shows its raw text (resolved) · Low

- **Code:** when a response does not match its Zod schema, `HttpClient` throws `ValidationError("Response schema validation failed")`. `resolveApiErrorMessage` falls through to its last branch and shows that text as the toast description.
- **Impact:** the operator sees an internal phrase with no hint what to do. It points at a version mismatch between the web app and the server, or a proxy that rewrites answers.
- **Recommendation:** map `ValidationError` to the same "unexpected response" text as an unreadable body, and keep the issues in the console for support.
- **Decision:** no.
- **Resolved (R15).** `resolveApiErrorMessage` maps `ValidationError` to the "unexpected response" message (English and Ukrainian). `HttpClient` logs the endpoint and the validation issues with `console.error` before it throws.

#### TD-WEB-017 · English text still uses the old product names "DSM" and "DayZ Server Manager" (resolved) · Low

- **Code (2026-12-07):** the product name is Aegis, but the English dictionary still says "DSM" or "DayZ Server Manager" in 16 strings: `locales/en-US/index.ts` (`SERVER_CONFIG_CREATED`, `SERVER_DELETED`, `serverExitReason.exited_while_offline`, three `serverFsIssues`), `en-US/serverSettings.ts` (`delete.*`, `config.missing*`, `config.lastChange.external`), `en-US/mods.ts` (the Workshop key hint), `en-US/profile.ts` (two theme hints), `en-US/shell.ts` (empty servers state, appliance settings title). The splash screen and some server messages (`server-dz-config.service.ts`, `server-fs-inspector.service.ts`, `main.ts`) use the old names too. The Ukrainian dictionary already says Aegis everywhere.
- **Impact:** English and Ukrainian name the product differently, and the English UI mixes two names.
- **Recommendation:** replace both old names with "Aegis" in the web dictionary and the server messages in one change, and update the tests that assert the old text (`EmptyServersState.test.tsx`, `ServerSettingsView.test.tsx`, `ServerConfigCard.test.tsx`, `server-config.utils.test.ts`, `server-status.spec.ts`, `splash.spec.ts`, `i18n.spec.ts`, `server-fs-inspector.service.spec.ts`). Kept out of R13 because D8 allows English changes only for plurals, codes and the server-name message. One exception is already made: the launch command shows the source label of Aegis-managed arguments, and it changed from "DSM" to "Aegis" in R13 part C, because that label sits in a command line next to Ukrainian text and both languages must show the same product name.
- **Decision:** no.
- **Resolved (R13 part C, decision D10).** Every visible English text says Aegis. Code comments that say "DSM" are unchanged.

#### TD-WEB-018 · Screen readers do not announce the path field hints (resolved) · Low

- **Code:** in `apps/web/src/features/steam/components/SteamStoragePathsCard.tsx` the hint under each path input has no id and is not in the input's `aria-describedby`. Only the "Not configured" tag is linked, so a screen reader announces the tag but not the hint.
- **Recommendation:** give each hint an id and add it to the input's `aria-describedby`, next to the tag id.
- **Decision:** no.
- **Resolved.** Each path input is described by its hint, after the "Not configured" tag when the path is unset. A validation error stays last, added by the kit `Input`.

#### TD-WEB-019 · The Steam Guard code request is only visible on the Steam settings page · Closed

- **Code (2026-12-09):** `useSteamAuthChallenge` opens its own `EventSource` and holds the challenge state. Only `SteamSettingsView` calls it, and only that page mounts `SteamGuardChallengeModal`. On any other page nothing listens for `STEAM_AUTH_CHALLENGE_EVENT`.
- **Impact:** SteamCMD waits for the code, and the server gives up after 90 seconds. An administrator who leaves the Steam page after clicking Sign in gets no dialog, no toast and no badge, and the sign-in fails with a timeout. A sign-in that something other than the Steam page starts would wait with nobody watching.
- **Recommendation:** mount the listener once in the app shell, not in the Steam page. Show a persistent notice (a toast that stays until the challenge ends, or a header badge) that opens the same code dialog from any page. Keep the Steam page behaviour. Reuse the one shared event stream if the shell already has one, so there is no second connection per user. Follow the toast contract: green on success, red on failure, and the notice goes away when the challenge expires or is answered.
- **Decision:** yes (product owner, 2026-12-09): wanted globally.
- **Resolved (2026-12-09).** `SteamGuardProvider` in `AuthedLayout` listens on the shared realtime stream (`useRealtimeEvent`), so the Steam page opens no second connection. `SteamGuardNotice` is a persistent, non-dismissable banner under the header on every page and opens the one shared dialog. The Steam page opens the dialog on its own. The 4 s info toast is removed, and a challenge with no end event is cleared locally after `timeoutSeconds` plus 2 s.
- **Changed later.** The banner duplicated the dialog (product owner), so it is gone: the dialog now opens by itself on any page.

#### TD-WEB-020 · The Steam settings page keeps showing "Steam Guard 2FA Pending" after a challenge ends without a status event · Closed

- **Code (2026-12-09):** after an abort, or any end of a challenge that emits only `steam.auth.challenge.expired` and no `steam.auth.status`, the Steam settings page keeps the badge "Steam Guard 2FA Pending" and the Authenticate button, although the challenge is gone. Seen in the live pass on `feature/global-steam-guard-notice` (fake SteamCMD, Chromium). After the 90 s expiry the status did change to `EXPIRED`. Whether `master` behaves the same is **unverified**.
- **Impact:** the page shows a pending sign-in that no longer exists, so the operator cannot tell that the request ended.
- **Recommendation:** first check whether `master` behaves the same. Then refresh the Steam session status when a challenge ends: either the web invalidates the settings query on a challenge end or `steam.auth.challenge.expired`, or the server emits a `steam.auth.status` event on abort.
- **Decision:** fix on the server.
- **Resolved (2026-12-09).** Cause (server side): `SteamRunnerService.abortChallenge` killed the process but never stored a status or sent `steam.auth.status`, so the stored status stayed `CHALLENGE_REQUIRED`, also after reload. `master` has the same code path. The expiry path already stored and sent `EXPIRED`. The abort now calls the sign-in's `onStatusChange('UNAUTHENTICATED')` (kept on the active challenge) and broadcasts `steam.auth.status`. The web already invalidates the settings query on every status event, so it needed no change.

#### TD-WEB-021 · The Mods page scrolls sideways on phones and squeezes its search box (resolved) · Medium

- **Verified (2026-12-10):** at 390 px the page was 718 px wide. The toggles in the table have a visually hidden input that is absolutely positioned, and the table's scroll region was not positioned, so the inputs escaped it. At 1024 and 768 px the mod search box was 55 and 43 px wide.
- **Resolved.** The `Table` scroll region is `relative`, which covers every table. Below `xl` the Mods search box takes its own row. Checked in the browser at 1920, 1280, 1279, 1024, 768 and 390 px.

#### TD-WEB-022 · The breadcrumbs wrap to three lines on phones (resolved) · Low

- **Verified (product owner, 2026-12-10):** at about 400 px the header trail wrapped to three lines and mostly repeated the page title.
- **Decision (product owner, 2026-12-10):** on phones show only the server name.
- **Resolved.** Below 640 px the header hides the trail and shows the active server name on one line, cut off with an ellipsis if long. Profile and appliance pages show neither. Wider screens keep the breadcrumbs.

#### TD-WEB-023 · The dashboard imports from the maintenance feature (accepted) · Low

- **Code:** `features/dashboard` (`ServerPowerButtons`, `ServerHero`) uses `useStartServer`, `useGracefulStop`, `useForceStop`, `StopServerDialog` and `useNow`, which `features/maintenance` exports through its `index.ts`, and reads the `maintenance.*` texts. `docs/architecture/frontend.md` says features do not import each other.
- **Recommendation:** move the shared hooks to `core/` if a third feature needs them.
- **Decision (product owner, 2026-12-11):** accepted. The header buttons must behave exactly like the Maintenance tiles, so they share the hooks. The exception is recorded in `frontend.md`.

#### TD-WEB-024 · Controls blocked by SteamCMD leave the tab order · Medium

`ServerUpdatesCard` and `ModsHeader` use native `disabled` with a `title`. `DSM-00346` asks for focusable `aria-disabled` controls with a tooltip that links to Steam settings.

#### TD-WEB-025 · Only the SteamCMD path shows a live status · Low

`SteamStoragePathsCard` shows the health status of the SteamCMD path, without its version. `DSM-00341` asks for a status next to every configured path.

#### TD-WEB-026 · Sonar: five accessibility issues in the web app (resolved) · Low

- **Code (Sonar, open 2026-12-26, rated Medium for reliability):**
  - `typescript:S6845`, `tabIndex={0}` on a `span` that shows a tooltip: `features/mods/mods.table-columns.tsx` lines 53 and 353. The tab stop makes the tooltip reachable by keyboard.
  - `typescript:S6845`, `tabIndex={0}` on a scrollable area: `components/layout/ErrorPage.tsx` line 68 (`pre`) and `features/mods/components/ReplaceRealFoldersDialog.tsx` line 35 (`ul`). Without it a keyboard user cannot scroll.
  - `typescript:S6848`, a key handler on a wrapper `div`: `components/layout/RunningTasksIndicator.tsx` line 61 (closes the popup on Escape).
- **Recommendation:** tooltips: use an element that is focusable by nature, such as a `button`. Scrollable areas: keep the tab stop and mark the issue as accepted in Sonar with this reason. Wrapper: give it `role="group"` and a label, or accept it.
- **Decision:** no.
- **Resolved (2026-12-26):** the tooltips are on buttons, the wrappers have `role="presentation"`, and the two scrollable areas keep their tab stop with a `NOSONAR` reason. To be confirmed by the Sonar scan.

#### TD-WEB-027 · Arrow keys on the log tabs drop keyboard focus (resolved) · Medium

- **Verified (2026-12-26):** on `/logs/rpt`, focus the selected tab and press the right arrow. The app opens `/logs/adm` and focus goes to the page body, so a second arrow press does nothing. The tabs in the Add Mod dialog keep focus.
- **Recommendation:** keep the tab list mounted across the log routes, or focus the selected tab after navigation.
- **Decision:** no.
- **Resolved (2026-12-26):** the log view focuses the selected tab again after the route change.

#### TD-WEB-028 · Log toolbar and Steam header are wider than a phone screen (resolved) · Low

- **Verified (2026-12-26, 390 px):** the four log pages scroll sideways (6 px in English, 56 px in Ukrainian): the toolbar with `Export incident` leaves its card and the search field is squeezed. `/settings/steam` scrolls 19 px in Ukrainian because the session tag does not wrap.
- **Recommendation:** let the toolbar buttons and the header tag wrap.
- **Decision:** no.
- **Resolved (2026-12-26):** the log toolbar and the Steam header wrap. Not yet checked in a browser at 390 px.

#### TD-WEB-029 · A token refresh can overwrite another account's remembered tokens · Medium

- **Found by reading the code (2026-12-27), not reproduced:** `setTokens` in `features/auth/auth.storage.ts` picks the store by "`localStorage` holds a user", while `get()` reads `sessionStorage` first. With one account remembered and another signed in for one tab only in the same browser, a token refresh in that tab writes over the remembered tokens.
- **Recommendation:** choose the store the way `get()` does, as `setUser` does.
- **Decision:** no.

## 5. Libraries (`libs/*` except `ui`)

The audit ran every library's tests with coverage, counted the usual smells, read the riskiest code (the process managers, the RCON packet decoder, the HTTP client) and fuzzed the `serverDZ.cfg` parser with 4,000 random inputs and seven adversarial ones.

| Library         | Tests             | Statements | Notes                                                                                                |
| :-------------- | :---------------- | :--------- | :--------------------------------------------------------------------------------------------------- |
| `api-contracts` | 10 files, passing | 99.58%     | 13 files, about 1,560 lines                                                                          |
| `dayz-config`   | 11 files, passing | 100%       | Parser and launch compiler. Random fuzzing found no crash (4,000 inputs in 135 ms)                   |
| `api-client`    | 9 files, passing  | 94.66%     | Typed client, one module per area                                                                    |
| `database`      | 4 files, passing  | 98.64%     | Schema, migrations, crypto. Branch coverage 86.79%                                                   |
| `platform`      | 5 files, passing  | 100%       | Process managers. Absolute paths for `taskkill` and `powershell`, identity checked before every kill |
| `rcon`          | 3 files, passing  | 100%       | The packet decoder never throws on bad input and checks length, header, checksum and type            |

No library has `any`, non-null assertions or TODO comments. The only `eslint-disable` lines are two in `dayz-config`.

### Findings

#### TD-LIB-001 · The `serverDZ.cfg` parser overflows the stack on deeply nested classes (resolved) · Medium

- **Verified:** `analyzeServerConfig` throws `RangeError: Maximum call stack size exceeded` for about 2,500 nested `class a {` blocks (25 KB). The config limit is 64 KiB, which allows about 6,500 levels. Other adversarial inputs (a 1 MB string, an unterminated comment, 60,000 assignments, 20,000 nested array braces) took between 2 and 150 ms and did not fail.
- **Code, not tried in the browser:** the web editor runs the same function while the operator types (`useMemo` in `ServerConfigCard`), so pasting such content would throw during render and reach the error boundary. On the server, `validate` and `save` call it without a guard, so the request ends as a 500. Real DayZ files nest three levels at most.
- **Recommendation:** add a depth limit (an error diagnostic such as `NESTING_TOO_DEEP` at depth 32) or make the parser iterative, and catch parser failures in the editor.
- **Decision:** no.
- **Resolved (accessibility fixes in components in use).** The parser handles classes with an explicit stack, so any nesting depth within the size limit parses without an error.

#### TD-LIB-002 · The HTTP client has no timeout and does not wrap odd successful responses (resolved) · Low

- **Code:** `HttpClient.request` calls `fetch` with no `AbortController`, so a request to a server that accepts the connection and never answers stays pending forever and the form's spinner never ends. A successful response with an empty or non-JSON body (a proxy page, a `204`) makes `response.json()` throw a plain `SyntaxError`, which is not an `ApiError` or a `ValidationError`, so the UI shows its generic fallback. `init.headers` is cast to a plain record, so a `Headers` object would be ignored.
- **Recommendation:** a default timeout (with the caller able to override it) that fails as an `ApiError` with a readable message, and one place that turns every failure into `ApiError`.
- **Decision:** no.
- **Resolved (data freshness and errors).** Every request has a 30 s limit (60 s for workshop calls, 120 s for SteamCMD calls). Timeouts, network failures and unreadable successful bodies throw an `ApiError` with a `kind`. A `Headers` object or a list of pairs is merged like a plain object.

#### TD-LIB-003 · The RCON client ignores server messages and sends no keep-alive · Low

- **Code, not tried against a real server:** the decoder understands the "message" packet type, but the client drops everything that is not a login or a command response (`client.ts`, the `onSessionMessage` handler). BattlEye's protocol expects the client to acknowledge server messages and to send a packet at least every 45 seconds. Today a session is short (login, `#shutdown`, close), so it does not matter. It will matter for the planned player list, chat and kick features that keep a session open.
- **Recommendation:** acknowledge messages and add a keep-alive before any feature holds a session open. Test against a real DayZ server.
- **Decision:** no.
- **Deferred (R15, product owner decision 2026-12-08).** Build the acknowledgement and the keep-alive with the first feature that holds an RCON session open (player list, chat, kick).
- **Built (`DSM-00166`), not verified:** the client acknowledges every server message and has an opt-in keep-alive; the player list holds a session. Still to test against a real DayZ server, including a stop while the session is held.

#### TD-LIB-004 · Contracts mix wire types, domain types and repeated rules (resolved) · Low

- **Resolved (R6):** the port range and defaults, the path rules, the password rule and the Steam constants are defined once (see TD-12, TD-13, TD-09, TD-14). The RCON client keeps its own printable-ASCII check on purpose: it guards the BattlEye wire protocol and is wider than the user-facing contract rule.
- **Resolved (R9):** the wire schemas accept ISO strings only; `utils/iso-date.ts` converts a `Date` once, in the mappers.

- **Code:** 11 fields use `z.string().datetime().or(z.date())`, so the same schema accepts a string from the wire and a `Date` from the database code (`mod.contract.ts` and others). The port range (1024 to 65535), the path rules, the RCON password character set and the mod folder rules appear in several schemas or libraries (see TD-13 and TD-12). The RCON client also has its own password check (printable ASCII, 0x20 to 0x7e), wider than the contract's, which excludes space and some punctuation.
- **Recommendation:** separate the wire schema (strings) from the mapping done in the database layer, and define each constant and rule once in the contracts library.
- **Decision:** no.

#### TD-LIB-005 · The database library reads the environment and seeds an account (resolved) · Low

- **Resolved (slice 3a of the first-run setup).** `initDatabase` opens and migrates only. It reads no environment variable and creates no account. The first account comes from the setup account that `prepareIdentity` creates at server start (see TD-SRV-008 and TD-07).

#### TD-LIB-006 · A process check starts PowerShell on every poll on Windows (resolved) · Low

- **Code:** `isAlive` checks the pid, then reads the process identity through `Get-CimInstance` in a new PowerShell process. The lifecycle poll (every 5 s by default) calls it for every re-adopted server. Starting PowerShell costs tens to hundreds of milliseconds of CPU each time on a host that is busy running a game server. Not measured.
- **Recommendation:** read the identity once when a process is adopted and check only the pid and a cheap start-time source during polls, or use a native handle.
- **Decision:** no.
- **Resolved (R9).** Not an issue as described: the lifecycle poll only checks the pid (`isPidRunning`). The identity read through PowerShell runs once per tracked server at reconcile, once at promotion to running, at spawn and before a kill. No code change.
