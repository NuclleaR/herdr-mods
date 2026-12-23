# Mod settings window — design

Status: approved 2026-12-04, implemented. Plan: `docs/superpowers/plans/2026-12-04-mod-settings.md`
(it also makes the Tasks panel show superpowers plans, the user's call).

## Intent

The mods go public. Other people need to change what is now a constant in the
code (how often a panel refreshes, how many log lines, where a recipe runs)
without editing the code. One window shows the settings of every installed
mod; most people set them once and forget them.

The user also does not want the Tasks and Timeline panels to run `hc` and
`jq` every 3 s while they are hidden: Herdr keeps a mod's timers running
after its block is hidden ("poll gently", `AGENTS.md`).

## Goals

- A new mod, **`nr-settings`**: a dialog opened by **Mod settings** in the
  command palette, the way `nr-links` adds **Edit link rules**.
- Left: the installed nr- mods that have settings. Right: the selected mod's
  settings, one per row: label, description, key, control.
- Controls: a number with − and + (and typed in), a segmented choice, a
  button (an action, not a value).
- A changed value is marked with a dot and has **Reset**; the mod has
  **Reset all**.
- A value is checked before it is saved: out of range or not a number shows
  why under the field and is not saved.
- A change applies at once, without a reload.
- `hm` installs `nr-settings` with any mod and removes it with the last one.
- Tasks and Timeline: two refresh settings, one while the panel is open, one
  while it is hidden. 0 = off. Hidden defaults to 0. Opening the panel
  always refreshes it at once, whatever the hidden setting and however long
  ago the last refresh was (5 min hidden, opened after 4: it refreshes on
  open). From then on the open setting applies. The refresh on open does not
  blank the panel: it shows the list it already has at once, and the new
  rows appear when the refresh ends (a Timeline refresh takes 2–3 s). Only a
  terminal never loaded before shows "Loading…".

## Non-goals

- Per-space values (as Panels has): a setting holds for every space.
- Text and dropdown controls: no setting below needs them.
- The Just pins and the Run button (the next project).
- A visibility check in Changes: it already polls like Herdr's own panel
  (git on a file change, else at most every 10 s, nothing while the window is
  inactive).

## Anti-goals

- A mod that needs `nr-settings` to work: every mod keeps its defaults in its
  own code and runs the same without the window (user: mods stand alone).
- A changed default: with nothing set, every mod behaves as today.

## The settings

Defaults are today's values. Ranges are Claude's proposal: **check them**.

| mod | key | label | control | default | range |
|---|---|---|---|---|---|
| tasks | `refresh_open` | Refresh while open | number, s | 3 | 1–60 |
| tasks | `refresh_hidden` | Refresh while hidden (0 = off) | number, s | 0 | 0–600 |
| timeline | `refresh_open` | Refresh while open | number, s | 3 | 1–60 |
| timeline | `refresh_hidden` | Refresh while hidden (0 = off) | number, s | 0 | 0–600 |
| prs | `refresh` | Refresh | number, s | 120 | 30–3600 |
| worktrees | `refresh` | Refresh | number, s | 120 | 30–3600 |
| worktrees | `fetch_timeout` | `git fetch` timeout | number, s | 30 | 5–300 |
| just | `run_in` | Run a recipe in | choice: Split below / New tab | Split below | |
| just | `justfile_check` | Look for a new justfile every | number, s | 60 | 10–600 |
| docker | `log_lines` | Log lines shown | number | 200 | 10–10000 |
| docker | `action_timeout` | Action timeout | number, s | 120 | 10–600 |
| quick-open | `rows` | Files listed | number | 200 | 50–2000 |
| branches | `rows` | Branches listed | number | 200 | 50–2000 |
| links | `edit_rules` | Link rules | button: Edit link rules | | |

`refresh_hidden` today is 3 s (the same timer); 0 is the user's new default.

## Approaches

Where the values live:

1. **`shared("nr.settings")`** — **picked.** Herdr's documented store for state
   every mod sees: persisted in `shared.json`, and a change re-renders every
   mod, so it applies at once. `settings.json` belongs to Herdr itself.
2. A file `~/.config/herdr-app/nr-settings.json`: editable by hand, but each
   mod must re-read it to see a change.
3. A settings screen in each mod: against the one-window idea, and repeated
   code.

## How it works

- **The declaration**: each mod's `mod-info.json` gets `settings`, a list of
  `{key, label, description, kind: "number"|"choice"|"action", default, min,
  max, unit, choices: [{value, label}], action: {command, args}}`.
- **Finding the mods**: the window reads `~/.config/herdr-app/nr-mods.json`
  (`installed`) and each installed mod's `mods/<name>/mod-info.json` with
  `fs/promises`, when it opens. No build step: it works with `hm dev` too.
- **The store**: `shared("nr.settings")` is `{ "<mod>": { "<key>": value } }`,
  only values that differ from the default; Reset deletes the key.
- **Reading a value**: a new `lib/settings.js`, copied into each mod with a
  setting: `setting(mod, key, fallback, check)` returns the stored value if it
  passes `check` (type and range), else `fallback`. The mod's own constant is
  the fallback, so a hand-broken `shared.json` cannot break a mod.
- **A timer that follows a setting**: a mod reads its interval on each tick
  of a short base timer and runs the refresh when the interval has passed, so
  a change applies without restarting the timer.
- **Open or hidden** (Tasks, Timeline): the panel is open when the window is
  shown (`window()?.visible`) and the layout's `panel` block is not hidden and
  shows this mod's panel id. A mod placed outside a `panel` block counts as
  open. On every change from hidden to open it refreshes at once and the
  open interval counts from there.
- **`hm`**: `nr-settings` is marked `auto` in its `mod-info.json`: `hm add`
  of any mod adds it, `hm rm` of the last other mod removes it, `hm list`
  does not offer it.

## Calls made by Claude (correct any)

- The list shows only installed mods that declare settings; a mod without
  settings is left out.
- Every interval is in seconds, PRs' and Worktrees' too (120, not 2 min).
- Mods are listed in their `order` (the tab bar's).
- The dialog's size and look follow the Better Config screenshot and the
  Panels popup.
- The Links row is a button that runs `mod.open nr-links`, the same as the
  palette command.

## Changed during the build

- The user, after the build: hotkeys in the dialog (Quick open Alt+F,
  Branches Alt+S), a fourth control kind `key`. Change captures the next key
  press; a key another action uses (any section of `keys.json`) is an error
  and nothing is saved (user); Remove leaves the mod without a key (user);
  Reset brings the default back. The value lives in `keys.json`, which Herdr
  reads live, not in `nr.settings`, and in `nr-mods.json` `keys`, so `hm rm`
  unbinds it and `hm` reinstalls keep it. A key needs Ctrl, Alt or Cmd, or is
  F1–F24 (Claude's call: a plain letter would be taken from typing).

- The user, after the build: in every timer 0 turns it off. The lower bound of
  Tasks/Timeline `refresh_open`, PRs/Worktrees `refresh` and Just
  `justfile_check` is 0 (labels say "0 = off"); the table above keeps the
  first ranges. Off still refreshes Tasks/Timeline once on opening; the
  justfile was then looked for once per folder, so one made later never showed;
  since 2026-12-22 a missing one is looked for again without a timer
  (`patches/tabs/ask-again.js`, `docs/design.md`). The two timeouts are not
  timers and keep their ranges.

- The Just `run_in` values are Herdr's `terminal.open` places as they are:
  `down` (Split below) and `tab` (New tab).
- The base timer's step is 1 s (`lib/poll.js` `TICK`).
- Each mod keeps its specs in `settings-spec.js` next to the `mod-info.json`
  declaration; `just test` fails when the two disagree. `nr-tabs`' copy of the
  Just `justfile_check` spec is checked the same way.
- The rest: the plan's Deviations.

## Left to the builder

- How the Just setting maps to Herdr's `terminal.open` (`place: "down"`) and
  a new tab.
- The base timer's step.
