# Bifrost design system

Bifrost should feel like an infrastructure console: calm, dense and precise, with the diagram as the hero.

## Principles

- **Dark first:** dark is the reference theme. Light mirrors the same roles, never a separate design.
- **Neutral chrome, color for meaning:** surfaces are near-neutral grays. Color only marks status, change actions, the accent and the cloud icons.
- **One accent:** indigo (`--accent`) marks selection, focus, the active view and the main call to action.
- **Infra data in mono:** identifiers, paths, regions, accounts, resource addresses, step names, counts and logs use `--font-mono`.
- **Dense, not cramped:** 13px base text, 28px controls, 4px spacing grid, hairline 1px borders.
- **Everything from tokens:** no raw colors or sizes in components. Add a token first if one is missing.
- **Nothing decorative moves:** motion only shows state (running spinners, pulsing dots, animated deploy wires).

## Tokens

All tokens live in `src/design/tokens.css`. Shared primitives are in `src/design/base.css`.

- **Type:** `--font-sans` (Inter Variable), `--font-mono` (JetBrains Mono Variable), sizes `--text-2xs` 10.5px to `--text-2xl` 24px.
- **Spacing:** `--space-0` 2px to `--space-10` 40px, on a 4px grid.
- **Radius:** `--radius-xs` 3px, `--radius-sm` 4px, `--radius` 6px, `--radius-lg` 8px, `--radius-xl` 12px.
- **Surfaces:** `--bg-app` (behind everything), `--bg-panel` (bars, sidebars, docks), `--bg-elev` (cards, buttons), `--bg-overlay` (dialogs, palette), `--bg-inset` (inputs, code, logs), `--bg-hover`, `--bg-active`, `--bg-selected`.
- **Borders:** `--border-subtle` (row dividers), `--border` (panels), `--border-strong` (controls), `--border-focus`.
- **Text:** `--fg`, `--fg-muted`, `--fg-subtle` (labels, meta), `--fg-faint` (placeholders, separators).
- **Status:** `--ok`, `--warn`, `--danger`, `--run`, `--idle`, each with a `-soft` background.
  - Deploy plan actions map to `--change-create`, `--change-update` and `--change-delete`.
- **Canvas:** `--canvas-bg`, `--canvas-dot`, `--canvas-ink`, `--wire`, `--wire-label-bg`, `--zone-line`, `--zone-fill`.
- **Code:** `--code-ln`, `--code-hl` and the `--tk-*` syntax colors for the Terraform panel.
- **Elevation:** `--shadow-1` (controls), `--shadow-2` (floating toolbars, popovers), `--shadow-3` (dialogs).
- **Layout:** `--topbar-h` 44px, `--statusbar-h` 26px, `--activity-w` 44px, `--sidebar-w`, `--inspector-w`, `--panel-head-h` 40px.

## Status language

| State | Token | Used for |
| --- | --- | --- |
| Ready, deployed, succeeded | `--ok` | Deployed stacks, finished steps, created resources |
| Running | `--run` | Deploys in progress, running steps, animated wires |
| Waiting, warning, pending sync | `--warn` | Plan review, validation warnings, unpushed changes, starter code |
| Failed, invalid, destructive | `--danger` | Failed steps, invalid wires, destroy and delete |
| Idle, draft | `--idle` | Never deployed, skipped or cancelled |

Dots (`.dot.ok`, `.dot.run`, …) and badges (`.badge.ok`, …) carry these states everywhere.

## Layout

- **Less is more:** no usage hints or explanatory paragraphs in panels and dialogs, only cost or data-loss warnings. Secondary actions (theme, .zip handoff, clear) live in the `⌘K` palette.

- **Top bar:** brand and breadcrumb (Projects / project name, renamed inline), a search icon for the command palette, Setup guide, MCP and the Deploy button.
- **Activity bar:** Bloques (left sidebar), Terraform, Ejecuciones and GitHub, with status badges.
- **Left sidebar:** the block palette with a filter.
- **Canvas:** only zoom controls. Deploy marks show while Ejecuciones is open or a run is live.
- **Inspector:** a fixed column next to the canvas for the selected block.
- **Dock:** one resizable right panel for Terraform, Ejecuciones or GitHub, so selection-driven Terraform highlighting works next to the inspector.
- **Status bar:** deploy state with the `simulado` badge, and the git repo and sync when there is one. Save state shows only when saving fails.
- **Shortcuts:** `⌘K` command palette, `⌘B` blocks, `⌘J` dock, `⌘I` properties.

## Canvas

- **Blocks:** the node box is the official icon of its cloud (44px, unmodified). Selection, hover rings, deploy rings and handles hug the icon.
  - The name and the mono type label sit below the icon, outside the box.
  - Deploy marks go on the top-right corner, the `</>` starter mark on the bottom-right.
- **Wires:** 1.4px `--wire` orthogonal lines with closed arrows, accent when selected, dashed `--danger` with a round badge when invalid.
- **Labels:** small mono pills on `--wire-label-bg`.
- **Zones:** dashed `--zone-line` rectangles with a mono uppercase tab title on the top-left edge.
- **Background:** a 16px dot grid in `--canvas-dot`.

## Components

- **Buttons:** `.btn` (secondary), `.btn.primary` (solid), `.btn.accent` (main CTA, one per screen), `.btn.danger`, `.btn.ghost`, sizes `.small`, `.large`, `.icon`.
- **Icon buttons:** `.icon-btn` for toolbars and panel headers. UI chrome icons come from `lucide-react` at 13 to 18px.
- **Panels:** start with `PanelHeader` from `src/shell/Shell.tsx`, then a scroll area with 12px padding.
- **Inputs:** `.input`, `.select` and `.field`, on `--bg-inset` with an accent focus ring.
- **Dialogs:** `Dialog` from `src/projects/Dialog.tsx`, with a sticky footer for `.dialog-actions`.
  - Confirmations use `ConfirmDialog` from `src/projects/ConfirmDialog.tsx`, never native `confirm`, `alert` or `prompt`, because the desktop webview doesn't show them.
- **Callouts:** `Callout` from `src/design/Callout.tsx` for inline notices and canvas popovers, in the tones `warning`, `error`, `success` and `info`.
  - Severity shows in the icon and title color, never in a colored side stripe.
- **Toasts:** `src/notices/` tells that an action failed, at the bottom right of the canvas or page, or inline with `NoticeSlot` when the action has its own place.
- **Error screen:** `ErrorScreen` from `src/shell/ErrorScreen.tsx` appears when rendering fails, below the top bar in a project and in the full window anywhere else.
