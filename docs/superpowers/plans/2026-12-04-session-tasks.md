# Session Tasks panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A side panel `nr-tasks` that shows the task list of the agent in the focused terminal, linked by a Claude Code hook that labels the terminal.

**Architecture:** A hook script (`nr-task.sh`, sh + jq) on each agent machine writes `nr.todo`, `nr.task`, `nr.session`, `nr.transcript` labels on the terminal with `hc label`. The panel reads the focused terminal's labels from `terminals()`, falls back to the branch, and reads the task folder's lists with `readTextFile(…, {on})`. Pure parsing lives in `tasks.js`, tested with `node:test`.

**Tech Stack:** Herdr mod API (gpui-kit, gpui-base, herdr), POSIX sh, jq, `hc`, node:test.

**Spec:** `docs/superpowers/specs/2026-12-04-session-tasks-design.md`

## Global Constraints

- Task lists: `doc/<folder>/TODO*.md` and `specs/<folder>/tasks.md` under the repo root; `tasks.md` / `TODO.md` first, then the others by name.
- Folder names: `{n}-…` or `<KEY>-{n}-…`; branches start with `{n}-` or `<KEY>-{n}-`.
- Order of truth: labels from the session (rule 1) > branch (rule 2, panel only) > "No task yet".
- The hook never blocks the agent: every path exits 0, prints nothing; does nothing without `HC_TERMINAL_ID`.
- Setup changes `~/.claude/settings.json` only on a button press, keeping every existing entry.
- Read-only panel; Claude Code only; no session renaming.
- No `void` operator. Comments and docs in English.

## Review Focus

- A new `claude` session in a terminal that ran another task: "No task yet" or the branch guess, not the old task (Task 2 `session start without todo clears labels`).
- A transcript where the agent only **read** another task's list (Task 2 `reads are ignored`).
- `settings.json` with the user's own hooks; setup twice (Task 3 tests).
- Nested, `* [x]`, `[X]` steps; SpecKit ids and tags; a plain step with brackets (Task 1 tests).
- A focused pane that is not a terminal (the viewer tab): the panel keeps the last terminal's task (Task 4, manual check).

---

### Task 1: Parsing helpers

**Files:** Create `mods/nr-tasks/tasks.js`; Test `mods/nr-tasks/tasks.test.mjs`

**Interfaces — Produces:**
- `parseTasks(text) -> { title, groups: {heading: string|null, steps, done, total}[], done, total }`; a step is `{id: string|null, tags: string[], text, done, depth}`; groups per `## ` heading, empty ones dropped.
- `taskId(branch) -> string|null`; `taskFolder(names, id) -> string|null`; `isTaskPath(path) -> boolean`; `taskFiles(names) -> string[]`.

- [x] **Step 1: Write the failing tests** (8 tests, incl. SpecKit phases, ids, tags).
- [x] **Step 2: Run** `node --test mods/nr-tasks/tasks.test.mjs` — FAIL (missing exports).
- [x] **Step 3: Implement** `mods/nr-tasks/tasks.js`.
- [x] **Step 4: Run** — 8/8 pass.
- [x] **Step 5: Commit** (when the user asks).

### Task 2: The hook

**Files:** Create `mods/nr-tasks/nr-task.sh`; Test `mods/nr-tasks/hook.test.mjs`

**Interfaces — Produces:** `sh nr-task.sh` with hook JSON on stdin; `PostToolUse` on a task list path → `hc label $HC_TERMINAL_ID nr.todo=<file> nr.task=<dir> nr.session=<id> nr.transcript=<path>`; `SessionStart` → the last task list written in the transcript, then `subagents/*.jsonl`, or the same labels with `nr.todo=` `nr.task=` cleared.

- [x] **Step 1: Write the failing tests** (10 tests with a stub `hc`, incl. SpecKit, reads ignored, clearing, no `HC_TERMINAL_ID`, bad JSON, `~/.local/bin/hc`).
- [x] **Step 2: Run** — FAIL (no script, exit 127).
- [x] **Step 3: Implement** `mods/nr-tasks/nr-task.sh`.
- [x] **Step 4: Run** `node --test mods/nr-tasks/hook.test.mjs` — 10/10 pass.
- [x] **Step 5: Commit** (when the user asks).

### Task 3: Setup script

**Files:** Create `mods/nr-tasks/setup.js`; Test `mods/nr-tasks/setup.test.mjs`

**Interfaces — Produces:** `SETUP` (run as `sh -c SETUP sh <hook text>`; exit 3 `missing jq|hc`, exit 4 settings not JSON) and `CHECK` (prints `yes` / `no`). Command in settings: `sh "$HOME/.claude/hooks/nr-task.sh"`; `SessionStart` without matcher, `PostToolUse` with `Write|Edit|MultiEdit`.

- [x] **Step 1: Write the failing tests** (6 tests).
- [x] **Step 2: Run** — FAIL (no module).
- [x] **Step 3: Implement** `mods/nr-tasks/setup.js`.
- [x] **Step 4: Run** `node --test mods/nr-tasks/setup.test.mjs` — 6/6 pass.
- [x] **Step 5: Commit** (when the user asks).

### Task 4: The panel

**Files:** Create `mods/nr-tasks/main.js`, `mod.json`, `mod-info.json`, `tasks.svg`; Modify `README.md`, `docs/design.md`

**Interfaces — Consumes:** Task 1 (`parseTasks`, `taskId`, `taskFolder`, `taskFiles`), Task 3 (`SETUP`, `CHECK`), the Task 2 script text read from the mod's own folder.
**Produces:** `mod-info.json` `{description, order: 35, icons: ["tasks.svg"], panel: {id: "tasks", label: "Tasks", icon: "tasks.svg", when: null}}`; `mod.json` `{place: "none", title: "Tasks"}`.

- [x] **Step 1: Write `main.js`** drawn like `nr-just` (bare props, header, scrolling list):
  - Terminal: `focused().terminal`; kept when the focused pane is not a terminal. Machine: the address part before `/`, else null.
  - Folder: label `nr.task`; else `panes()` branch and cwd → `git rev-parse --show-toplevel` → `ls doc specs` → `taskFolder(names, taskId(branch))`.
  - Files: `ls <folder>` → `taskFiles`; each `readTextFile` + `parseTasks`.
  - Header "Tasks", overall `done/total`, ↻. Per file: name (click → `tab.new {mod: "nr-preview", props: {file, on, cwd: root}}` when installed), title, per group: heading, `done/total`, a 4 px bar, steps (☑/☐, indent `depth * 14`, id dimmed, tags as chips, done dimmed); a fully done group folded (click toggles).
  - "No task yet"; **Set up** when `CHECK` says `no`; `missing …` shown as the error.
  - Refresh every 3 s and when the terminal changes; a request counter drops stale answers.
- [x] **Step 2: Run** `herdr-app check ~/.config/herdr-app/mods/nr-tasks` after `hm add tasks` (dev mode) — check passed.
- [x] **Step 3: Manual check** with `herdr-app shot`: a PV agent on `10.255.4.122` shows its task by branch or label. (PV-6856 by branch, 48/48; Set up pressed by the person put the hook there, keeping its PreToolUse hooks; the hook found the right TODO on a copied real transcript in 38 ms.)
- [x] **Step 4: Docs** — README Mods row and a paragraph; `docs/design.md` row; `node --test mods/*/*.test.mjs` all pass.
- [x] **Step 5: Commit** (when the user asks).

## Deviations

- Steps render inline Markdown (code spans, no `**`/`__`), indented continuation lines join their step, and words wrap one by one (user review). Later the step text became a selectable `TextView.markdown`: the word-by-word divs could not be selected or copied (user, 2026-12-04).
- Step colours come from the theme, softened but kept at WCAG AA 4.5:1 (`colors.js`); ✅/⬜ emoji instead of ☑/☐ (emoji-over-SVG rule).
- Set up is a link in the task line when a task is found; the box shows only with no task.
- A refresh reuses the task and hook check while terminal, `nr.task` label and (for a branch guess) branch are the same; a timer tick is skipped while a load runs.
- SessionStart picks the newest task-list write by entry timestamp across the transcript and subagents.
- The panel's hook check replaces an outdated `nr-task.sh` on a set-up machine (settings untouched); Set up keeps a symlinked `settings.json` a link.
- A closed terminal shows "The terminal is closed", never the Set up box.
- After the user hit it (2026-12-10): branch `2026-11-27-model-api-migration` read as task `2026` and showed `doc/2026-12-08-restore-guard`. A branch starting with a date (`YYYY-MM-DD-`) has no task number now, and a `doc`/`specs` folder named exactly as the branch's last segment wins over the number match (`taskFolder(names, id, branch)`). The branch guess was reached because the agent ticked its TODO with `sed -i` through Bash, which the Write|Edit|MultiEdit hook does not see.
- After the user hit it (2026-12-23): in tman the agent wrote `specs/003-…/tasks.md` with a Bash heredoc, which the hook does not see, so the panel stayed on 002. The user's call: detect SpecKit and take the feature from it, no hook or `settings.json` change. `speckit.js` looks for `.specify` from the session's spec folder, else the terminal's folder, upwards, and reads `feature_directory` on every refresh. A `doc/` TODO or a superpowers plan from the hook still wins; without `feature.json` nothing changes.
