# UI controls, data display, editor and log viewer

Status: Approved.

Scope: package R12 of the [fix roadmap](../engineering/fix-roadmap.md), which is packages 5, 7 and 8 of the [UI kit fix plan](../engineering/ui-kit-fix-plan.md). Findings from the tech debt register: `TD-UI-016`, `024` to `027`, `030` to `033` (form controls); `036`, `039` to `041`, `050`, `056`, `057`, `066`, `069`, `073` to `075` (data display); `060` to `065` (editor and log viewer); `067` and `068` (`FileUploader`). Translations stay in R13, lint rules in R14.

## 1. Decisions

| Id  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Four branches, in order, each merged before the next starts: `cr/ui-controls-basic` (part A), `cr/ui-controls-composite` (part B), `cr/ui-data-display` (part C), `cr/ui-editor-logs` (part D).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D2  | Already decided by the product owner and kept as written: keep `Autosuggest`, `DatePicker`, `TagInput`, `TagSelect` and `KpiCard` (TD-UI-023, 040); keep `Select` `clearable`, `renderOption` and `renderValue`, each with a test and a story (TD-UI-024); `Toggle` has `primary` and `danger` only (TD-UI-027); `DatePicker` gets locale support (TD-UI-032); `Table` scrolls sideways on phones (TD-UI-054); no sliding tab indicator (TD-UI-058); rebuild the editor search panel from kit components (TD-UI-060); `CodeDiffView` switches to unified on narrow containers (TD-UI-061); no "Copy all" in the viewer (TD-UI-064); replace the header trail with the kit `Breadcrumbs` (TD-UI-066); `FileUploader` names the single file it uses when several are dropped (TD-UI-068). |
| D3  | Strings added or changed in the kit stay English with defaults and props. The message provider and the translations are R13.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D4  | Behavior of the screens that use these components does not change, apart from the fixes listed below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## 2. Requirements

### Part A: basic controls

- R-CTL-1 (`TD-UI-016`): `PasswordInputProps` derives from `InputProps`. `showToggle` is removed.
- R-CTL-2 (`TD-UI-024`): the keyboard and option helpers of `Select` move to `select.utils.ts`. `renderOption` and `renderValue` get a test and a story. No component file passes 400 lines.
- R-CTL-3 (`TD-UI-025`): `Select` sets `aria-controls` only while the listbox is mounted. `T` is restricted to `string | number`. The popup uses the shadow and radius tokens (already provided by `PopupSurface`; verify).
- R-CTL-4 (`TD-UI-026`): `Checkbox` and `Toggle` drop the redundant `aria-checked`. `Checkbox` has no `autoFocus` prop (`TD-UI-076`). Tests check the native state.
- R-CTL-5 (`TD-UI-027`): confirm `Toggle` has `primary` and `danger` only, with a hover token and a knob token.

### Part B: composite controls and `FileUploader`

- R-CMP-1 (`TD-UI-030`): `TagSelect`. The trigger is not a combobox that contains buttons. Focus moves to the search field on open and returns to the trigger on close. The search field has an accessible name. Disabled options are skipped. One key handler.
- R-CMP-2 (`TD-UI-031`): `TagInput`. Escape closes the popup and keeps one open state. A chip shows the label. A click on the field focuses the input. The input stays (disabled) at `maxTags`. A `name` prop works in native forms. `transformTag` is stable. Highlight uses `aria-activedescendant`, not `aria-selected`.
- R-CMP-3 (`TD-UI-032`): `DatePicker`. The trigger is named by the visible label. `locale` and week start props. No dependence on `react-day-picker` internals for focus. The default stylesheet overrides are reduced to tokens. Validation messages are props with English defaults.
- R-CMP-4 (`TD-UI-033`): `Autosuggest`. One of `disabled` or `aria-disabled`, clear button target and focus ring from the shared rules, fixed strings become props with defaults.
- R-CMP-5 (`TD-UI-067`, `068`): `FileUploader`. The drop zone is a native `<button>` described by the constraints. Focus moves to the file card after selection and back after removal. A polite announcement names the file. The remove label includes the file name. Extra dropped files show "Only one file is allowed. Using `<name>`." `onInvalid` is handled. `customClassName` and the guard comments are removed. The error uses the shared error style.
- R-CMP-6 (`TD-UI-062`): `CodeEditor` takes the field props (`label`, `id`, `name`, `required`, `error`, `onBlur`) through the shared field shell. This item is in part D.

### Part C: data display

- R-DSP-1 (`TD-UI-036`): `StatusTag` `role` is opt-in. `Tag` drops `aria-label` on a plain `span`.
- R-DSP-2 (`TD-UI-039`): the `Tag` remove button is an icon-only `Button`. The negative margin becomes a spacing token.
- R-DSP-3 (`TD-UI-040`, `069`, `073`, `074`): `KpiCard`, `HeroBanner`, `ProgressBar` and `Skeleton` get the listed role, name, token and encoding fixes. `ProgressBar` requires a name and the countdown in `SteamGuardChallengeModal` gets one. `Skeleton` announces once per loading area.
- R-DSP-4 (`TD-UI-041`): `Card` renders `0` children, and its padding and `EmptyState` widths use tokens.
- R-DSP-5 (`TD-UI-050`): `Table` spreads consumer props before the internal handlers, uses one sort-state type, drops the unused `TableEmpty` props, scopes the column checkbox ids, and has a loading state with skeleton rows.
- R-DSP-6 (`TD-UI-056`, `057`): `Tabs` reads tab order from the DOM, sets `aria-controls` only for mounted panels, includes counts in the accessible name, has one `aria-label` prop, skips disabled items for the default, merges `containerClassName`, and memoizes its context.
- R-DSP-7 (`TD-UI-066`): `Breadcrumbs` fits the router, the collapse is correct, the current page uses `aria-current="page"`. `Header` uses it.
- R-DSP-8 (`TD-UI-075`): the column list offers "move up" and "move down" for touch (already done in the mods table; extend to the shared hook) and announces each move politely.

### Part D: editor and log viewer

- R-EDT-1 (`TD-UI-060`): the search panel is built from the kit `Input`, `Checkbox` and `Button`, with label props. The editor theme reads the semantic tokens and named sizes.
- R-EDT-2 (`TD-UI-061`): `CodeDiffView` falls back to the unified layout on narrow containers, requires a name, and shows `+` and `-` text markers.
- R-EDT-3 (`TD-UI-062`): the field props of R-CMP-6.
- R-LOG-1 (`TD-UI-063`): the live region announces once when following pauses and no longer counts lines.
- R-LOG-2 (`TD-UI-064`): the viewer documents the windowing limit. No code change.
- R-LOG-3 (`TD-UI-065`): `height` accepts a CSS value, the prop names match the kit, severity uses the semantic color tokens, and the default severity match is anchored to the log format.

### All parts

- R-ALL-1: Each changed component keeps or gets a story for each behavior, and its tests pass. Tests query by role, label and text.
- R-ALL-2: The register marks each finding resolved with a one-line note, and the roadmap shows the part as implemented.
- R-ALL-3: A live pass checks the changed components in both themes, with the keyboard, and with reduced motion emulated. Components with no consumer in the app are checked in Storybook.

## 3. Out of scope

- Translations of the new strings (R13), lint rules (R14), `TD-UI-072`.
- A sliding tab indicator, "Copy all" in the viewer, a native phone layout for `Table`.
- The live log page itself (`DSM-00208`).

## 4. Decided points

- Four branches (D1), in the order A, B, C, D.
- Part D is done now and checked in Storybook, because the editor items are already decided and `LogViewer` has no consumer yet.
- R-DSP-8 is the polite announcement of each column move only; the move up and down menu exists.
