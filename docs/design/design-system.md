# Aegis Design System

|              |                                                                                                                                                                  |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**   | Draft for product owner review                                                                                                                                   |
| **Verified** | Tokens, fonts, themes and layout against `libs/ui/src/styles`, `apps/web/src/components/layout`, `features/theme` and `features/flavor-text` at commit `e047499` |
| **Audience** | Maintainers and AI agents                                                                                                                                        |
| **Note**     | Where the code and an earlier design decision disagree, the code wins and the difference is listed in [Open questions](#open-questions).                         |

The UI kit lives in `libs/ui` (`@aegis/ui`). Storybook is the component catalogue (`pnpm storybook`). This document covers the decisions behind it.

## 1. Intent

Aegis should feel like a calm, dependable control room, not a generic admin template and not a game HUD. It serves the [Modern UI/UX pillar](../product/vision-and-scope.md#2-pillars): fast, accessible, themeable, smoothly animated, and thoughtful in small details.

- **Operational clarity first.** Status, activity and events are scannable at a glance.
- **Atmosphere stays secondary.** The DayZ world informs the identity, but scenery never competes with data.
- **One product.** Every page uses the same shell, components, spacing and status language.
- **Real data only.** Production screens never show decorative placeholder values. Unavailable data is shown as unavailable.

Avoid: aggressive military-HUD styling, heavy blur or transparency behind dense text, neon accents, hard shadows, oversaturated charts, mixed corner radii or icon styles, and dashboards that expose every action.

## 2. Brand

- **Name:** Aegis. **Descriptor:** DayZ Server Manager.
- **Logo:** the `Logo` component (`apps/web/src/components/layout/Logo.tsx`) is a first-party SVG with a tent mark (`aegis-logo__tent`), a loading state and a hover animation. It stays a bespoke asset and does not come from an icon library.
- **Icons:** Lucide line icons only. Icon-only controls carry an accessible label. Use the icon-only `Button` (`icon` plus a required `aria-label`) at a target of at least 24 px. `ghost` is the padded low-emphasis action; `text` is an inline action with a 24 px pseudo-element hit area that adds no height (not navigation: use a link).

## 3. Themes and tokens

Colors come only from semantic CSS variables (`var(--color-primary)` and so on). Components never hardcode HEX values. Variables are defined per theme in `libs/ui/src/styles/themes.css` and exposed to Tailwind in `theme.css` (`@theme inline`).

### Themes

Twelve themes, six light and six dark, applied through `data-theme` on `<html>`. The operator picks a preferred light theme and a preferred dark theme, and the mode switches between them (`features/theme`).

| Light (default `vanilla`) | Dark             |
| :------------------------ | :--------------- |
| `vanilla`                 | `obsidian`       |
| `frostline-light`         | `frostline-dark` |
| `chernarus-light`         | `chernarus-dark` |
| `livonia-light`           | `livonia-dark`   |
| `badlands-light`          | `badlands-dark`  |
| `krasno-light`            | `krasno-dark`    |

Older theme ids (for example `tokyo`, `darcula`) are mapped to current ones when settings load.

### Token groups

| Group     | Tokens                                                                                       |
| :-------- | :------------------------------------------------------------------------------------------- |
| Surfaces  | `canvas`, `surface`, `surface-subtle`, `surface-hover`, `surface-elevated`, `sidebar`        |
| Borders   | `border`, `border-subtle`, `border-hover`                                                    |
| Text      | `text-main`, `text-secondary`, `text-muted`, `text-inverse`                                  |
| Brand     | `primary`, `primary-hover`, `primary-light`, `primary-border`, `primary-fg`                  |
| Status    | `success`, `warning`, `danger`, `info`, each with `-light`, `-border` and `-fg`              |
| Charts    | `chart-blue`, `chart-teal`, `chart-sky`, `chart-other`, `chart-grid`                         |
| Shape     | `radius-card` 12 px, `radius-banner` 16 px                                                   |
| Elevation | `shadow-card`, `shadow-card-hover`, `shadow-dropdown`                                        |
| Type      | `text-caption` 11 px, `text-micro` 10 px, `text-metric` 27 px, `text-display` 32 px          |
| Form text | `text-form-label` 12 px, `text-form-hint` 11 px                                              |
| Logo type | `text-logo` 18 px and `text-logo-sub` 8 px (sidebar logo)                                    |
| Overlays  | `scrim`, `toggle-knob`, `on-image`, `on-image-surface`, `hero-start`, `hero-mid`, `hero-end` |
| Z-index   | `--z-popup` 50, `--z-toast` 60, `--z-modal` 70 (used as `z-[var(--z-popup)]`)                |

The default theme uses Aegis Royal Blue (`--color-primary: #3366d6`). The status colors keep their meaning in every theme: green is healthy, amber needs attention, red is critical or destructive, blue is the primary action or neutral information.

### Rules

- **No hardcoded values.** Every color, font size, spacing exception, radius, shadow and fixed dimension comes from a token. A literal such as `text-[11px]` or `#fff` in a component is a defect. Existing violations are tracked in the [tech debt register](../tech-debt.md).
- **One focus ring.** Every focusable kit component uses `focus-ring` (2 px ring, 2 px offset, `--color-primary`, defined in `theme.css`) through a variant: `focus-visible:focus-ring`, `focus-within:focus-ring` for a wrapper around an inner input, `peer-focus-visible:focus-ring` for a custom control next to a hidden input. No `ring-1` focus style.
- **Inset ring in clipped containers.** The outside ring of `focus-ring` is cut off by a parent with `overflow-hidden` or `overflow-auto`. For a focusable element flush inside such a parent (a scroll region, a tab list), use `focus-visible:focus-inset-ring` (2 px ring drawn inside). Do not remove the ring.
- **One form style.** A field label is `text-form-label font-medium` in the main text color. A hint and an error are `text-form-hint`, secondary color for a hint and the danger color for an error.
- **Scrim, knob, popups.** Dialog backdrops use `bg-scrim` (one value in every theme). The toggle knob uses `bg-toggle-knob`. Popups (menus, selects, date picker, tooltip) use `--shadow-dropdown` and `z-[var(--z-popup)]`. Menus, selects and the date picker use `rounded-xl`; the tooltip is a small label and keeps `rounded-md`.
- **Exception: `HeroBanner` is dark in every theme.** It sits on a photo or a dark gradient, so its text and glass surfaces use `on-image` and `on-image-surface`, and its gradient uses `hero-start`, `hero-mid` and `hero-end`. These tokens are defined once and do not change per theme.
- **`HeroBanner` with a `backgroundImage`** keeps the dark gradient on top, darker on the left, so the text stays readable, and anchors the picture to the right edge (25% from the top). It assumes the subject sits on the right. Pictures change with a 1 s crossfade over the previous one. These are fixed choices for the dashboard header, not props, until a second page needs another look.
- Name tokens by role (`danger`), never by appearance (`red-500`).
- Never rely on color alone. Pair every state color with text or an icon.
- Add a new token to every theme or to none.
- Keep chart series distinguishable by more than hue.

### Inventory of arbitrary values in `libs/ui` (R-TOK-6)

Replaced by tokens: `min-h-kpi` and `min-h-hero` for the card and banner heights, `-mr-1` on the `Tag` remove button, every `text-[Npx]` (11, 10, 9, 13, 27, 32 px; also 18 and 8 px in the app sidebar), every `ring-*` focus style, `bg-black`, `bg-white`, `text-white`, `border-white` and `rgba(...)` in components, the `z-50` and `zIndex: 50` of popups, the popup shadows, and the segmented `Tabs` height (36 px for the whole list: `h-7.5` triggers inside `p-0.5` and the border).

The R14 lint rule (`aegis/no-arbitrary-value`) now enforces this: an arbitrary value outside `[var(--...)]` fails `pnpm lint` in `libs/ui` and `apps/web`, and each value below carries an `eslint-disable-next-line` comment with its reason. A value with an exact Tailwind scale class uses it instead (spacing steps of 4 px, including the quarter steps such as `w-4.75` for 19 px, `opacity-6`, `stroke-3`, `wrap-anywhere`). `apps/web` keeps its own exceptions (letter spacing, line heights, the 28 px and 13 px sign-in text, viewport-bound sizes) the same way.

Left as is, with the reason:

| Value                                           | Where                                                            | Reason                                                      |
| :---------------------------------------------- | :--------------------------------------------------------------- | :---------------------------------------------------------- |
| `w-[min(24rem,100vw-1rem)]`                     | `NotificationMenu`                                               | Viewport-bound width, no token form.                        |
| `max-h-[calc(100dvh-2rem)]`                     | `Modal`                                                          | Viewport-bound height, no token form.                       |
| `stroke-[2.5]`                                  | check icon in `NotificationMenu`                                 | Icon stroke weight at 12 px; the scale has no `stroke-2.5`. |
| `transition-[...]` with a property list         | `Card`, `KpiCard`, `ProgressBar`, `TableColumnVisibility`, toast | Transitions only the properties that change.                |
| `[scrollbar-width:none]`                        | `Tabs` list                                                      | No Tailwind utility for `scrollbar-width`.                  |
| `before:animate-[shimmer_1.6s_infinite]`        | `Skeleton` wave                                                  | Keyframes plus duration, no token form.                     |
| `ring-2 ring-[var(--color-primary)]/20`         | `FileUploader` drag-over state                                   | A drop highlight, not a focus ring.                         |
| `z-10` on `HeroBanner` and `DatePicker`         | local stacking inside the component                              | Not a popup layer; stays inside its own stacking context.   |
| `max-w-[85vw]` and `z-50` on the sidebar drawer | `apps/web` `Sidebar`                                             | App layout, outside the kit; moves with the layout work.    |

## 4. Typography

- **Sans:** Inter (300 to 700). **Mono:** IBM Plex Mono (400 to 600), for logs, code and configuration.
- Use monospace only for raw content such as logs and `serverDZ.cfg`, never for navigation or explanations.
- Build hierarchy from size, weight, color and spacing together. Use tabular numerals for values that update.
- Both fonts are bundled with the app from the Fontsource packages (`libs/ui/src/styles/fonts.css`), with Latin and Cyrillic subsets. The app makes no request to Google Fonts.

## 5. Shape, spacing and controls

- Spacing follows a 4 px base scale (Tailwind utilities).
- Cards use `radius-card` (12 px). Banners use `radius-banner` (16 px). Pill shapes are only for genuinely pill-shaped controls such as status tags.
- **Controls are 36 px high** (`h-9`). The kit has no `size` prop. A control that wraps an input exposes `containerClassName`.
- Prefer a fine border plus a soft shadow over a heavy shadow alone. Elevation signals hierarchy or interaction, so not every card gets a different shadow.

### Shared blocks

Build new controls and popups from these blocks, not from copies of their markup.

- **`FormField`** is the shell of every form control: outer wrapper (`containerClassName`), label (`text-form-label`, required asterisk hidden from assistive tech), and one message line below the control. The error (`role="alert"`, id `{id}-error`) replaces the hint (id `{id}-hint`). The control renders itself as a child and lists the message ids in `aria-describedby` through `getFieldDescribedBy`.
- **`controlSurfaceClasses({ error, disabled, focusWithin })`** gives a bordered control its surface, border color, focus ring and disabled state. Use `focusWithin` when the ring belongs to a wrapper around an inner input.
- **`PopupSurface`** is the floating panel of every dropdown, picker and menu: fixed position, `--z-popup`, `--shadow-dropdown`, `rounded-xl`, one border and surface color, and the `animate-popup-enter` motion. The caller sets position and size through `style` and `className`. It portals itself into the overlay host.
- **Overlay host (`overlay-host`).** `useOverlayHost()` returns the element overlays render into: the topmost open `Modal` dialog, else `document.body`. `Modal` registers its dialog with `registerModalHost`. A native modal makes everything outside it inert, so `PopupSurface`, `Toaster` and `Tooltip` portal into the host and a popup or toast inside a modal stays clickable. Only these three and the host call `createPortal`. Stacking comes from the tokens `--z-popup`, `--z-toast` and `--z-modal`; no source uses a literal z-index such as 9999.
- **Toasts.** Default durations: success and info 4000 ms, warning 6000 ms, danger until dismissed; an explicit `duration` wins. The title is a `p`, not a heading, and the live region is the toast root only. The dismiss target is at least 24 px.
- **`Tooltip`** wraps no element: it clones its child with a ref, `aria-describedby` (only while open) and handlers, and keeps the child's own. Hover opens it after `TOOLTIP_OPEN_DELAY_MS` (250 ms), keyboard focus opens it at once, and it closes after `TOOLTIP_CLOSE_DELAY_MS` (100 ms). Touch (pointer type, `touchstart` and the compatibility `mouseenter` that follows it) never opens it, so essential text must not live only in a tooltip. The child must accept `ref` and handler props, and must be enabled or `aria-disabled`: a natively `disabled` element fires no events, so the tooltip never opens.
- **`usePopup(alignment, { role, id })`** returns `triggerProps` (`ref`, `aria-expanded`, `aria-haspopup`, and `aria-controls` only while open) and `popupProps` (`ref`, `id`, and `role` when given). Spread them on the trigger and the popup instead of writing ARIA by hand. Escape closes through the hook state.
- **Menus.** `Select` is for form fields. `FloatingMenu` (one value) and `DotsFloatingMenu` (row actions) are for toolbar and filter choices. Both render the trigger with the kit `Button`, accept disabled options, and use `useMenuKeyboard({ isEnabled, count, isOpen, isPositioned, initialIndex })` for focus on open, arrows, Home and End.
- **`OptionRow`** is the row of every list popup (`role="option"`). One highlight style (`--color-surface-subtle`), one selected style (primary tint), one disabled style. Render it as `li`, `div` or `button` through `as`.
- **`useMergedRef(...refs)`** merges a forwarded ref with internal refs into one callback ref. Never write `'current' in ref` by hand.
- The outer wrapper class is `containerClassName` on every control. `className` styles the control itself. There is no `customClassName`.
- **Tone map (`tone/tone.utils.ts`)** holds the six tones (`default`, `primary`, `success`, `warning`, `danger`, `info`), the three variants (`subtle`, `solid`, `outline`) and the two shapes (`rounded`, `pill`). `Tag`, `StatusTag`, `Notice` and the toast read it, and those four components name no semantic color class themselves. `info` uses `--color-status-info` everywhere. `StatusTag` is a `Tag` with a status dot and `role="status"`. `Tag` has no `neutral` variant: `color="default"` is the neutral look.
- **`danger` is the only name** for the severe `Notice` variant and toast type. `showToast.error` stays as a helper that shows a danger toast. A danger notice and a danger toast use `role="alert"`. The other notice variants use `role="status"`, and `Notice` sets no `aria-live`.
- **`titleAs`** sets the heading element of `Notice` (default `h5`), `Card` (default `h3`) and `EmptyState` (default `h3`).
- **`Loader`** is the only spinner: `variant` (`spinner`, `dots`, `pulse`), `size`, `label`, `className` and `decorative`. It takes its color from `currentColor`, so a caller sets the color through `className`. A decorative loader is `aria-hidden` with no role and no label. Use it inside a control that already announces the busy state, such as `Button` with `isLoading`.
- **`EmptyState` `compact`** gives a small empty state for table rows and menus (`py-5`, smaller title). `TableEmpty` and the notification menu render it.
- **No fixed test ids.** Kit components never set a `data-testid` themselves. A `data-testid` passed by the caller lands on the root element, and tests otherwise query by role, label and text.
- **Messages.** `UiMessagesProvider` takes a deep-partial `messages` map and merges it over its parent provider, or over `defaultMessages` (English) when there is none. `useUiMessages()` reads the map. A message is a string, or a function that takes one params object (for example `pagination.page({ page })`). Every user-facing `aria-label` and default string in the kit comes from the map, and an explicit prop (`label`, `closeLabel`, `emptyText`) wins over it. Translations, plural forms and the code editor phrases are not part of the map yet (TD-UI-072).

### Modal and confirmations

- **`Modal`** is the only dialog in the app: a native `<dialog>` opened with `showModal()` when it mounts. Props: `title`, `description`, `icon`, `size` (`sm`, `md`, `lg`), `footer`, `isBusy`, `initialFocusRef`, `role` and `onClose`. There is no `open` prop: the caller mounts it to open it and unmounts it to close it. `Modal` never closes itself.
- `onClose` runs for the close button, Escape and a backdrop click. While `isBusy` is true all three do nothing and the close button is disabled. The panel uses tokens only (`--color-border`, `--shadow-card`, `bg-scrim`).
- **Focus.** On open, focus goes to `initialFocusRef`, else the first enabled form control, else the first action that is not the close button, else the dialog. On unmount, focus returns to the element that was focused before.
- **Scroll lock** is one global CSS rule, `body:has(dialog[open])`. Code never sets `document.body.style`. The mobile navigation drawer uses the same idea through a `data-scroll-lock` attribute.
- **`ConfirmDialogShell`** is the shared `alertdialog` of `Confirmation` and `KeywordConfirmation`: variant icon, close button, Cancel (focused on open) and Confirm with the lockout countdown. `KeywordConfirmation` adds a labelled input with the instruction linked through `aria-describedby`.
- **Confirm flow.** Confirm only calls `onConfirm`; nothing closes inside the kit. The caller keeps the dialog mounted and passes `isLoading` while the action runs (spinner on Confirm; Cancel, close, Escape and backdrop locked), and unmounts it on success. On failure the dialog stays open and the red toast shows; the toast renders inside the open modal, so it is visible and clickable. The synchronous discard prompt is the one case that closes at once.

## 6. Layout

The application is desktop-first and also works on a phone.

| Part    | Behavior                                                                                                                                                                                                               |
| :------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sidebar | Fixed 228 px rail from the `lg` breakpoint, sticky and full height. Below `lg` it becomes an off-canvas drawer (260 px) with a scrim. It holds the logo, the server selector, grouped navigation and the user profile. |
| Header  | Mobile menu button, breadcrumbs (on phones only the server name), notification menu, theme toggle and a help button that opens the documentation modal.                                                                |
| Content | `PageContainer` with consistent padding. Long pages scroll vertically. There is no right sidebar.                                                                                                                      |
| Footer  | In the content flow. A quote with a subtitle on the left, the app version on the right.                                                                                                                                |

Navigation is grouped by scope: server pages, appliance settings (`/settings/steam`, `/settings/app`) and user pages. It is defined in `apps/web/src/core/navigation/navigation.config.ts`.

### Planned: dashboard (`DSM-00112`)

Design intent for the dashboard, not yet built:

- A 12-column grid. A server hero on top with state, name, address, uptime, players and the lifecycle actions, because the server context is explicit there.
- One row of equal KPI cards, normally four.
- Two related charts side by side (7/5 or 6/6). Events, performance and the log panel use full width.
- No quick-action grid. Each action lives in its own context: lifecycle in the hero, mods in Mods, backups in Backups.
- Full mod management and configuration never move onto the dashboard. A compact summary links to them.

## 7. Motion

- Motion explains a change, keeps orientation or gives feedback. It is short, subtle and never delays work.
- Prefer opacity and small transforms. No bouncing and no constant pulsing in monitoring views.
- Live metric updates are calm and never shift the layout.
- `prefers-reduced-motion` is honored by one global rule in `libs/ui/src/styles/theme.css`: animations and transitions end at once. The loader spin (`animate-spin`) stays and runs slower (1.5 s), because a still spinner does not show progress.
- Never encode important status in animation alone.

## 8. Accessibility

The baseline target is WCAG 2.2 AA.

- Keyboard access for navigation, menus, dialogs and forms, with a visible focus ring and a predictable focus order.
- Semantic headings and landmarks. Navigation regions carry `aria-label`.
- Confirmation dialogs open with a safe default and explain the consequence.
- Text zooms without clipping critical controls.

## 9. States and feedback

Every meaningful component defines: loaded, loading, empty, error, disabled, and stale or disconnected where data is live. Loading skeletons keep the final geometry. An error says what failed and what to do next.

Every user-initiated mutation gives explicit feedback. The contract lives in [conventions](../engineering/conventions.md) and is summarized in `CLAUDE.md`.

**Toast and bell.** A toast reports the result of an operator's request. The bell lists background events that no request waits for, written through `notifyBackground`; its history is kept per user (50 entries) and cleared on sign-out. A toast never writes to the bell.

| Failure                                                                                         | Feedback                              |
| :---------------------------------------------------------------------------------------------- | :------------------------------------ |
| 400 or 409 with `fieldErrors` that a form shows                                                 | Inline errors and focus, no toast     |
| A named error code that a form shows inline (invalid Workshop input, missing Steam Web API key) | Inline text or notice, no toast       |
| Any other failure, including no field errors                                                    | Red toast                             |
| Success                                                                                         | Green toast                           |
| Background event (stop, restart, Steam sign-in)                                                 | Bell entry; Steam sign-in also toasts |

## 10. Content and tone

- Labels are short and direct: "Online", "Restart server", "Update available", "Last backup".
- Errors and critical workflows use precise language with no jokes.
- The product voice is calm, capable and grounded. It is never melodramatic or military.
- Atmospheric copy belongs in the footer quote, not in anything an operator must act on.

### Footer quote

`FlavorText` shows one quote and subtitle from `apps/web/src/features/flavor-text/flavor-text.data.ts`, which is the source of truth for the wording. It changes every 60 seconds, counted from when the app opened, so moving between pages does not restart it. The text crossfades with a small vertical offset, and the transition is static under reduced motion.

## 11. Review checklist

Before approving a page or component:

- Colors come from tokens and the page works in a light and a dark theme.
- Controls are 36 px, radii and spacing use the shared values.
- Status is not conveyed by color alone, and focus is visible.
- Loading, empty, error and disabled states exist.
- Destructive actions are confirmed.
- Reduced motion is respected and live updates do not shift the layout.

## Open questions

1. **Quote rotation (answered 2026-12-08).** The old design said the footer quote must not rotate, and should change per session. Decision: keep the rotation every 60 seconds, as the code does (`useFlavorText`, `interval = 60_000`).
2. **Fonts (answered 2026-12-08).** Decision: bundle the fonts locally. Inter and IBM Plex Mono come from the Fontsource packages, so a LAN or offline host shows the right fonts and no page load contacts Google.
3. **Sidebar collapse and global search.** The old design had a collapsible icon-only sidebar and a global search or command palette. Neither exists in the code. Are they planned?
4. **Section voice.** The old materials included a long phrase bank for hero banners on each page (`HeroBanner` is used only by the dashboard header, and none of the phrases are in the code). Keep it as a future concept, or archive it?
5. **Contrast across 12 themes.** The target is WCAG 2.2 AA. Is there a measured audit of every theme, or should that be a tech-debt item?
