# herdr-mods — design

Status: **approved 2026-12-01, implemented**. How to use it: README.md.

## Goal

Install Herdr mods one by one, by name, without cloning a repo:

```bash
curl -fsSL https://github.com/NuclleaR/herdr-mods/releases/latest/download/install.sh | bash
hm add quick-open
```

Not published on herdr.dev (no `herdr-mod` topic).

## Decisions

- Repo `NuclleaR/herdr-mods`, public, at `~/dev/herdr-mods`.
- Prefix `nr-` for every mod, the built clones, the layout, the links file and
  the `shared()` keys (`nr.repo`, `nr.git`, `nr.just`, `nr.panels`, `nr.switches`,
  `nr.settings`, `nr.just.pins`, `nr.prs.mergeMethod`, `nr.mrs`, `nr.board`, `nr.weekly`,
  `nr.pane-folders`).
- A mod pane has no folder of its own in `panes()`, and Herdr does not show one
  mod another's props. So `nr-preview` writes its folder and machine per pane to
  `shared("nr.pane-folders")` (`lib/pane-folder.js`), and every mod that acts on
  "the focused folder" (search, quick-open, branches, changes, prs, board,
  worktrees, vscode, and nr-tabs' `repo-space.js`, which publishes `nr.repo` and,
  through `just-space.js`, `nr.just`) reads it first when a mod pane has the focus.
- CLI named `hm` (short to type).
- Tools run with the PATH a terminal has, not Herdr's plain one: many live in
  mise, `~/.cargo/bin` or `~/.local/bin`. `lib/exec-tool.js` runs a tool
  directly first, then through the user's login shell, then `mise exec`. When
  only `mise activate` in `.bashrc`/`.zshrc` puts mise on PATH, the login shell
  does not see it, so mise's usual install paths (`~/.local/bin`,
  `~/.local/share/mise/bin`, `/usr/local/bin`, `/opt/homebrew/bin`) are tried. Every
  mod and tabs patch that runs a tool goes through it; only `sh` runs directly.
- Linux and macOS only, no Windows. `hm` keeps to bash 3.2 (macOS's
  `/bin/bash`: no `mapfile`) and BSD `sed`; the mods use `sh` and `/` paths.
- Distribution: GitHub Releases — one `.tar.gz` per mod, `patches.tar.gz`
  (`patches/` + `lib/`), `index.json`, `install.sh`, `hm`; built by GitHub
  Actions on a `v*` tag. First tag `v0.1.0`.
- dotenv installs the mods on its machines.
- Icons and marks inside panels and popups are emoji wherever an emoji can
  stand in; an SVG only where it can't (a spinner that turns, a shape no emoji
  has). The tab-bar buttons of the panels stay SVG: emoji look wrong in that
  row. Decided 2026-12-04; nr-prs (✅ 📋; the branch icon stays SVG and open stays ↗, the user's call), Ports (📋 ✅ 🛑) and the search fields of the
  branch switcher and quick open (🔍) were converted then.
- A Herdr update may break the `nr-tabs` / `nr-files` patches: the rebuild then
  keeps the previous build and says so. Accepted.

## Mods

| name | was |
|---|---|
| `nr-preview` | `nr-micro` until 2026-12-04, before that `open-in-micro`; since 2026-12-03 a Ctrl+click shows the file instead of editing it; since 2026-12-04 in its own read-only viewer (`main.js`, a mod tab: `tab.new {mod, props}`), not bat in a terminal, whose selection was awkward. Since 2026-12-23 it shows pictures too. Design: `docs/superpowers/specs/2026-12-04-file-viewer-design.md` |
| `nr-quick-open` | `my-quick-open` |
| `nr-files-edit` | `my-files` patch |
| `nr-changes` | new: fork of Herdr's Changes with stage, unstage, discard, Edit |
| `nr-vscode` | `open-in-vscode` |
| `nr-prs` | `my-prs` (without the link handler since `nr-links`); since 2026-12-04 a Branch tab: the focused branch's MR/PR with overview, comments (Send to agent) and checks, parsed in `branch-pr.js`. Plan: `docs/superpowers/plans/2026-12-04-just-and-prs.md`. Since 2026-12-07 Mine reads and writes the MR list cache `shared("nr.mrs")` (per repo, `lib/mr-cache.js`; the fetch is `lib/mr-list.js`), shared with `nr-board`; ▦ opens the board |
| `nr-board` | new (2026-12-07): MR kanban board. Since 2026-12-07 not a tab: its `main_view` makes `nr-layout` wrap the shipped `main` block in a stack `main-stack` (`main`, `board`), one board for the window that follows the shown space's repo (`shared("nr.repo")`). `lib/main-stack.js` switches it; its `button.stack` makes `nr-tabs` draw a Board toggle, and `nr-tabs`' tab click shows the terminals again; Alt+B opens a 2 px overlay that toggles and closes, like `nr-vscode`. Columns from per-repo rules in `shared("nr.board")` (`rules.js`), moves change labels (`forge.js`), red after N days in a column (`stale.js`, from the label and approval history). Merge comes from `lib/merge.js` and `lib/merge-methods.js` (shared with nr-prs); merged-worktree checks and Remove from `lib/wt-git.js`, `wt-forge.js`, `wt-spaces.js`, `wt-remove.js` (shared with nr-worktrees, moved out of it). Design: `docs/superpowers/specs/2026-12-07-mr-board-design.md`, plan: `docs/superpowers/plans/2026-12-07-mr-board.md` |
| `nr-weekly` | new (2026-12-07): a week of work in a tab (`tab.new {mod}`; its button and palette command go through a 2 px overlay that shows the space's Weekly tab or makes one; the user's call, not Board's stack). It only draws: `~/.local/bin/herdr-weekly` on the space's machine prints the JSON (run through the login shell, `loginArgv` in `lib/exec-tool.js`), cached per machine and week in `shared("nr.weekly")`. Install / Reinstall put the mod's Python stub there (`install.js`, Reinstall backs the old script up). Design: `docs/superpowers/specs/2026-12-07-weekly-design.md` |
| `nr-branches` | new: Alt+S branch switcher; reuses `nr-prs`' open-branch logic (`lib/worktree.js`) and quick-open's matcher (`lib/fuzzy.js`) |
| `nr-ports` | new: listening dev servers and containers by space. A server is a runtime process (node, bun, deno, python, ruby, java, php): Claude Code and VS Code also listen from project folders, so the folder alone can't tell. Opened by the machine's address, not a tunnel |
| `nr-links` | split from `nr-prs`: Ctrl+click link handler, `nr-links.json`, Links button and palette command |
| `nr-tasks` | new (2026-12-04): the task list of the focused terminal's agent, `doc/<task>/TODO*.md`, SpecKit `specs/<feature>/tasks.md` or (since 2026-12-04) a superpowers plan `docs/superpowers/plans/<name>.md`, that one file grouped by `### Task`; a Claude Code hook (`nr-task.sh`, put on a machine by the panel's Set up) labels the terminal with the list its session wrote (`hc label`), else the branch names the task. Since 2026-12-23 a SpecKit project shows the feature in `.specify/feature.json` (`speckit.js`), before a `specs/` label and the branch. Design: `docs/superpowers/specs/2026-12-04-session-tasks-design.md` |
| `nr-timeline` | new (2026-12-04): the prompts of the focused terminal's Claude Code session; a click opens a card with the prompt and the agent's reply. The transcript is found from the terminal's foreground pid (`hc get`) and `~/.claude/sessions/<pid>.json`, no hook, and only its new tail is read. It does not scroll the terminal: Claude Code runs on the alternate screen, where Herdr has no history. Design: `docs/superpowers/specs/2026-12-04-timeline-design.md` |
| `nr-context` | new (2026-12-07): how full the focused terminal's Claude Code context is, by category, as the desktop app's Context popover, and its skills, plugins and MCP servers, as its Extensions popover. The total is the last main-chain `usage` in the transcript (found as Timeline finds it); categories are estimates (`≈`): memory, skill and agent files (plugins' included, read from their install folders) by size / 4, fixed numbers from one `/context` run for system prompt and tools, Messages the rest. Plugin switches and ↑ run `claude plugin enable|disable|update --scope user`; skill switches write `skillOverrides` in the session's `.claude/settings.local.json`, as `/skills` does; MCP is read-only. ↻ Reload sends `ctrl+u` and `/reload-plugins` / `/reload-skills` with `hc`. Design: `docs/superpowers/specs/2026-12-07-context-design.md` |
| `nr-search` | new (2026-12-09): Ctrl+Shift+F Search tab, `rg --json` over the working copy or `git grep` over every branch, limited through `head` in one `sh -c`; a preview beside the list; Enter opens `nr-preview` (with `ref` for a branch). `mod-info.json` `takes` lets `hm` replace Herdr's `terminal.search` binding and give it back. Design: `docs/superpowers/specs/2026-12-09-search-design.md` |
| `nr-worktrees` | `my-worktrees` |
| `nr-just` | `my-just`; since 2026-12-04 a click on a row only unfolds it and ▶ runs (no run by accident), 📌 pins per justfile folder and machine in `shared("nr.just.pins")` (user's calls) |
| `nr-docker` | `my-docker`, plus podman and logs (a terminal tab runs the CLI through `toolArgv`, the same PATH lookup as `execTool`) |
| `nr-panels` | `my-panels` |
| `nr-settings` | new (2026-12-04): the Mod settings dialog (command palette). Each mod declares its settings in `mod-info.json` and keeps the same specs in `settings-spec.js`; values in `shared("nr.settings")`, read through `lib/settings.js` with the mod's own default. `auto`: `hm` installs it with any mod and removes it with the last. Tasks and Timeline poll through `lib/poll.js`: one refresh interval while the panel is shown, another while hidden (0 = off), and a refresh at once when it is opened. A setting may name a `store` key: then it lives under `nr.settings[store]` and every mod that declares it shows the same value (the MR list refresh, `nr-mrs`, under PRs and Board). Design: `docs/superpowers/specs/2026-12-04-mod-settings-design.md` |

Built by `hm`, not installable by name: `nr-tabs` (when a mod has a `panel` or
`button`), `nr-files` (with `nr-files-edit`), `nr-layout` (when any of those, a
link handler or a `replaces` mod is installed, or it exists already).

`nr-links` owns the link rules, so they work without `nr-prs`: they are not
about merge requests. `lib/open-link.js` and `lib/link-rules.js` hold the logic;
`nr-prs` gets its own copy for its ↗ button, which therefore follows the same
rules with or without `nr-links`. The rules are edited through a visible entry
(tab-bar button, palette command `"palette"` in `mod.json`, `hm links`), since a
config file nobody sees gets forgotten.

`nr-changes` is a fork, not a build: Herdr's `changes/main.js` copied into the
repo once and changed there. `replaces: "changes"` makes `nr-layout` show it in
the shipped Changes block. Herdr's later changes to its panel are not picked up;
porting them is manual. Chosen over a patch because stage/unstage/discard and
the commit change touch the status parsing, the row and the commit, too many
anchors for a patch to survive Herdr updates.

## The modular tab bar

The old `my-tabs` patch named every button. Now `hm` generates, from the
installed mods' `mod-info.json`:

- the button lines spliced after Herdr's Changes button, styled like it: when
  the row is narrow they drop their labels, then go, as Files and Changes do;
  the row's width sums (`panelWidths`, `iconWidths`) add theirs (`nrWidths`);
- the start of `render`: only the detectors the panels need (`repo`, `git`,
  `just`), and hiding a panel whose detector says "not here". That answer is not
  final (`ask-again.js`): it is asked again on coming back to the folder, on
  switching the panel on, and, in a local folder, when `watchFolder` reports the
  missing file. On a remote machine only the first two apply;
- `buttons.js`: `PANELS` and `SWITCHES`. `nr-tabs` shares `SWITCHES` as
  `nr.switches`, so `nr-panels` shows exactly the installed switches.

Icons of all installed mods are copied into `nr-tabs`: Herdr does not draw SVGs
through a symlinked mod folder (`hm dev`).

Since Herdr 0.1.18 the main layout's tab row is `sheet-tabs`, not `tabs`:
`nr-tabs` is a clone of `sheet-tabs` (its `mods/tabs/` window icons stay
Herdr's). Since 0.1.20 the layout gives Files and Changes `props: {bare: true}`
(flat on the sheet, a 32 px header); `nr-layout` gives the nr- panels the same
props, and each panel draws itself the way Herdr's do, the card look without
`bare`.

## State

`~/.config/herdr-app/nr-mods.json`: `source` (`release` or `dev` + `path`),
`tag`, `installed`, and the keys `hm` bound per mod, so `rm` unbinds only those,
and only while they still hold the same action.

## Migration from the `my-` setup

- `my-links.json` is copied to `nr-links.json` when that is missing.
- `nr.panels` falls back to `my.panels` until the first change: no switch is lost.
- A key bound to `mod.open:<was>` is taken over (`alt-f` → `nr-quick-open`).
- The old `my-*` mods and `my-layout` stay until removed by hand: `hm` touches
  only `nr-*`.

## Changes from the draft

- CLI `hm` instead of `herdr-mods`; `rm` instead of `remove`; `add all`.
- No `requires`: no mod needs another (each has its own copy of `lib/` files).
- A key already used for something else is warned about and skipped, not asked.
- `button` covers the sliders button too (`label` absent = icon only, `switch`
  false = not in the Panels popup).
