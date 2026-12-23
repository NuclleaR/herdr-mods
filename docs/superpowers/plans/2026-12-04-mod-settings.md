# Mod settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One **Mod settings** dialog for every installed nr- mod, the settings it lists wired into the mods, Tasks and Timeline quiet while hidden, and the Tasks panel showing superpowers plans.

**Architecture:** Each mod declares its settings in `mod-info.json` and keeps the same specs in its own `settings-spec.js`; values live in `shared("nr.settings")` and are read through `lib/settings.js`, falling back to the mod's default. `nr-settings` finds the installed mods' declarations at open time with `fs/promises`; `hm` installs it with any mod.

**Tech Stack:** Herdr mod API (`gpui-kit`, `gpui-base`, `herdr`), plain ES modules, `node --test`, bash 3.2 (`cli/hm`).

**Spec:** `docs/superpowers/specs/2026-12-04-mod-settings-design.md`

## Global Constraints

- Every default is today's value; with nothing set every mod behaves as today. Exception: Tasks and Timeline `refresh_hidden` defaults to 0 (off).
- No mod needs `nr-settings` or another mod: a mod reads its value with its own fallback.
- Store: `shared("nr.settings")` = `{ "<mod name>": { "<key>": value } }`, only values that differ from the default.
- Numbers are whole numbers; intervals are seconds.
- Opening a hidden Tasks or Timeline panel refreshes it at once, whatever `refresh_hidden` is, and does not blank it ("Loading…" only for a terminal never loaded).
- No commits: the user commits when they ask. Files are read and changed with Read, Edit, Write only (no sed, cat, head, tail, echo on files). No `void` operator.
- Before asking the user to test: `just reload`. Docs (README, `docs/design.md`, spec, this plan's boxes and Deviations) change in the same task as the code.
- Emoji inside panels and dialogs, no new SVG.

## Review Focus

1. A hand-broken `shared.json` (`"3"`, `-5`, `2.5`, `null`, an unknown key, a mod key that is not an object): the mod uses its default, the dialog shows the default as unchanged. Test: Task 0.1 `readSetting` cases.
2. Hidden → open with `refresh_hidden` 0 and the last refresh minutes old: one refresh at once, then the open interval. Test: Task 0.2 `pollDue` cases.
3. `mod-info.json` and `settings-spec.js` disagree (default 3 in one, 5 in the other): the declarations test fails. Test: Task 0.3 declarations test.
4. Typed `""`, `abc`, `2.5`, `0` where min is 1: an error under the field, nothing saved. Test: Task 0.1 `validate` cases.
5. A terminal's task switching from one superpowers plan to another (same `nr.task` folder, other `nr.todo`): the panel shows the new plan. Test: Task 1.1 `stillKnown` case.

---

## Phase 0: preparation

### Task 0.1: `lib/settings.js`

**Files:**
- Create: `lib/settings.js`
- Test: `mods/nr-settings/settings.test.mjs` (imports `../../lib/settings.js`)

**Interfaces:**
- Produces: `KEY = "nr.settings"`; a spec is `{ key, kind: "number", default, min, max } | { key, kind: "choice", default, choices: [value…] } | { key, kind: "action" }`; `validate(spec, raw) -> { ok: true, value } | { ok: false, error }`; `readSetting(store, mod, spec) -> value`.

- [x] **Step 1: Write the failing tests**

```js
test("validate number", () => {
  const s = { key: "refresh_open", kind: "number", default: 3, min: 1, max: 60 };
  assert.deepEqual(validate(s, "5"), { ok: true, value: 5 });
  assert.deepEqual(validate(s, 7), { ok: true, value: 7 });
  for (const bad of ["", "abc", "2.5", 2.5, null]) assert.equal(validate(s, bad).ok, false);
  assert.deepEqual(validate(s, "0"), { ok: false, error: "From 1 to 60" });
  assert.deepEqual(validate(s, "61"), { ok: false, error: "From 1 to 60" });
  assert.deepEqual(validate(s, "x"), { ok: false, error: "A whole number" });
});
test("validate choice", () => {
  const s = { key: "run_in", kind: "choice", default: "down", choices: ["down", "tab"] };
  assert.deepEqual(validate(s, "tab"), { ok: true, value: "tab" });
  assert.equal(validate(s, "left").ok, false);
});
test("readSetting falls back to the default", () => {
  const s = { key: "refresh_open", kind: "number", default: 3, min: 1, max: 60 };
  assert.equal(readSetting(undefined, "nr-tasks", s), 3);
  assert.equal(readSetting({ "nr-tasks": { refresh_open: 10 } }, "nr-tasks", s), 10);
  for (const v of ["3", -5, 2.5, null]) assert.equal(readSetting({ "nr-tasks": { refresh_open: v } }, "nr-tasks", s), 3);
  assert.equal(readSetting({ "nr-tasks": "x" }, "nr-tasks", s), 3);
  assert.equal(readSetting("x", "nr-tasks", s), 3);
});
```

`readSetting` accepts only a stored number for a number spec (a stored `"3"` is broken, not typed text).

- [x] **Step 2: Run, expect FAIL** — `node --test mods/nr-settings/settings.test.mjs`: module not found.
- [x] **Step 3: Implement `lib/settings.js`** — errors exactly `"A whole number"`, `"From <min> to <max>"`, `"One of: <a>, <b>"`.
- [x] **Step 4: Run, expect PASS.**

### Task 0.2: `lib/poll.js`

**Files:**
- Create: `lib/poll.js`
- Test: `mods/nr-settings/poll.test.mjs`

**Interfaces:**
- Produces: `due(now, last, seconds) -> boolean` (seconds 0 = never); `pollDue({ now, last, shown, wasShown, open, hidden }) -> boolean`; `panelShown(root, id, win) -> boolean`; `TICK = 1000`.

`panelShown`: false when `win?.visible === false`; true when the layout has no `panel-body` node or it has no child with this `id` (the mod sits elsewhere); else `panel` is not hidden and `panel-body.active === id` (the same test as `sheet-tabs/main.js:240-243`).

- [x] **Step 1: Write the failing tests**

```js
test("pollDue", () => {
  const base = { now: 600_000, last: 0, open: 3, hidden: 0 };
  assert.equal(pollDue({ ...base, shown: true, wasShown: false }), true);      // opened: at once
  assert.equal(pollDue({ ...base, shown: false, wasShown: false }), false);    // hidden, off
  assert.equal(pollDue({ ...base, shown: false, wasShown: false, hidden: 300, last: 360_000 }), false);
  assert.equal(pollDue({ ...base, shown: false, wasShown: false, hidden: 300, last: 300_000 }), true);
  assert.equal(pollDue({ ...base, shown: true, wasShown: true, last: 598_000 }), false);
  assert.equal(pollDue({ ...base, shown: true, wasShown: true, last: 597_000 }), true);
});
test("panelShown", () => {
  const tree = (hidden, active) => ({ id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-body", active, children: [{ id: "tasks" }, { id: "timeline" }] }] }] });
  assert.equal(panelShown(tree(false, "tasks"), "tasks", { visible: true }), true);
  assert.equal(panelShown(tree(false, "timeline"), "tasks", { visible: true }), false);
  assert.equal(panelShown(tree(true, "tasks"), "tasks", { visible: true }), false);
  assert.equal(panelShown(tree(false, "tasks"), "tasks", { visible: false }), false);
  assert.equal(panelShown({ id: "root", children: [] }, "tasks", null), true);
});
```

- [x] **Step 2: Run, expect FAIL.**
- [x] **Step 3: Implement `lib/poll.js`** (its own `findNode`, no import).
- [x] **Step 4: Run, expect PASS.**

### Task 0.3: the store edits and the declarations

**Files:**
- Create: `mods/nr-settings/values.js`
- Test: `mods/nr-settings/values.test.mjs`, `mods/nr-settings/declarations.test.mjs`

**Interfaces:**
- Consumes: `validate` (Task 0.1).
- Produces:
  - `setValue(store, mod, spec, value) -> store` (a new object; a value equal to the default deletes the key; an empty mod entry is dropped);
  - `resetValue(store, mod, key) -> store`, `resetMod(store, mod) -> store`;
  - `isChanged(store, mod, spec) -> boolean`;
  - `declaredMods(installed, infos) -> [{ name, title, order, settings }]`: only mods with a non-empty `settings`, sorted by `order` (missing = 50), `title` = `info.title ?? name without "nr-"`;
  - `checkDeclaration(name, info, spec) -> string[]`: each `mod-info.json` setting has `key`, `label`, `description`, a known `kind`; a number has whole `min ≤ default ≤ max` and may have `unit`; a choice has 2–6 `choices` `{value, label}` and its default among them; an action has `button` and `action: {command, args}`; and its `key`, `kind`, `default`, `min`, `max`, choice values equal the mod's `settings-spec.js` entry (`spec` = that module's `SETTINGS`, an array).

Declaration in `mod-info.json`:

```json
"title": "Tasks",
"settings": [
  { "key": "refresh_open", "label": "Refresh while open", "description": "How often the panel reads the task list while you see it.", "kind": "number", "unit": "s", "default": 3, "min": 1, "max": 60 }
]
```

- [x] **Step 1: Write the failing tests** — `values.test.mjs`: `setValue` then `isChanged` true; `setValue` to the default leaves `{}`; `resetMod` drops only that mod; `declaredMods(["nr-a","nr-b"], {...})` drops the mod without settings and sorts by order. `declarations.test.mjs`: for every `mods/*/mod-info.json` with `settings`, import `mods/<m>/settings-spec.js` and assert `checkDeclaration(...)` is `[]`; plus a unit case where the spec's default differs → one error.
- [x] **Step 2: Run, expect FAIL.**
- [x] **Step 3: Implement `values.js`.**
- [x] **Step 4: Run `just test`, expect PASS.**

### Task 0.4: the dialog

**Files:**
- Create: `mods/nr-settings/main.js`, `mods/nr-settings/mod.json`, `mods/nr-settings/mod-info.json`

**Interfaces:**
- Consumes: `KEY`, `validate` (0.1); `setValue`, `resetValue`, `resetMod`, `isChanged`, `declaredMods` (0.3).

- [x] **Step 1: `mod.json`** — `"place": "none"`, `"title": "Mod settings"`, an `overlay` of kind `"dialog"` sized for two columns (about 760×520; units per `AGENTS.md`'s overlay section, as `nr-links/mod.json` does), `"palette": [{ "title": "Mod settings", "command": "mod.open", "args": { "name": "nr-settings" }, "words": "settings config preferences options mods nr" }]`.
- [x] **Step 2: `mod-info.json`** — `description`, `"lib": ["settings.js"]`, `"auto": true`, `"order": 99`, no panel, no button.
- [x] **Step 3: `main.js`**
  - On init: read `${appHome()}/nr-mods.json` (`installed`) and each `${appHome()}/mods/<name>/mod-info.json` with `fs/promises`; a missing or broken file skips that mod. Then `declaredMods`.
  - Left: the mod titles; the first is selected.
  - Right: the selected mod's title and **Reset all** (only when something changed); one row per setting: label, description (muted), `<mod>.<key>` (dim, monospace), the control, a dot (accent) and **Reset** when changed.
  - Number: − / typed field / + and the unit; − and + step by 1 within the range; the typed value is checked on Enter and on leaving the field; an error shows under the row in the `blocked` colour and nothing is saved. Choice: segmented buttons. Action: a button; it closes the dialog, then runs `action.command` with `args`.
  - Every change: `setShared(KEY, setValue(shared(KEY), …))`.
  - Empty state: "No installed mod has settings".
  - Esc closes (`closeOverlay(props().overlay)`).
- [x] **Step 4: Check** — `just check nr-settings`: no errors.

### Task 0.5: `hm` and the docs

**Files:**
- Modify: `cli/hm` (`cmd_add`, `cmd_rm`, `cmd_list`, `build_tabs` line 361)
- Modify: `README.md`, `docs/design.md`

- [x] **Step 1: `cli/hm`**
  - `cmd_add`: after the installs, when a mod without `auto` is installed and `nr-settings` is not, `install_mod nr-settings`.
  - `cmd_rm`: `hm rm settings` while another mod is installed warns "nr-settings comes with every mod" and keeps it; after the removals, when no mod without `auto` is left, `remove_mod nr-settings`.
  - `cmd_list`: leaves out `auto` mods.
  - `build_tabs`: also copies `lib/settings.js` into `nr-tabs` (for `just-space.js`, Phase 5).
- [x] **Step 2: Verify** — `bash -n cli/hm`; `hm add tasks` (dev: reinstalls) → `nr-mods.json` `installed` lists `nr-settings`; `hm list` does not; `just reload`; the palette shows **Mod settings** and the dialog says "No installed mod has settings".
- [x] **Step 3: Docs** — README: a `settings` paragraph (palette command, comes with every mod, values in `shared.json`), `mod-info.json` fields `title`, `settings`, `auto`; `docs/design.md`: an `nr-settings` row and `nr.settings` in the shared keys.

## Phase 1: Tasks

### Task 1.1: superpowers plans

**Files:**
- Modify: `mods/nr-tasks/tasks.js`, `mods/nr-tasks/nr-task.sh:5-6,24-25`, `mods/nr-tasks/main.js:50-91`
- Test: `mods/nr-tasks/tasks.test.mjs`, `mods/nr-tasks/hook.test.mjs`

**Interfaces:**
- Produces: `isPlanPath(path) -> boolean` (`/docs/superpowers/plans/<name>.md`); `isTaskPath` true for it too; `parseTasks(text, level = 2)`: groups under `#`×level headings; `stillKnown(known, now)` also compares `now.todo` (the `nr.todo` label).

A plan is one file: the task is `{ folder: dirname, file: basename, by: "session" }` from `nr.todo` when `isPlanPath(nr.todo)`; `load` reads only that file and parses it with `level` 3 (steps under `### Task N: …`).

- [x] **Step 1: Failing tests** — `isPlanPath("/r/docs/superpowers/plans/2026-12-04-x.md")` true, `"/r/docs/superpowers/specs/x.md"` false; `parseTasks(plan, 3)` on a two-task sample gives groups `"Task 0.1: lib/settings.js"` and `"Task 1.1: …"` with their steps, and `## Phase 0` is not a group; `stillKnown` false when only `todo` differs; hook test: a `PostToolUse` Edit of `…/docs/superpowers/plans/p.md` labels `nr.todo` with it.
- [x] **Step 2: Run, expect FAIL.**
- [x] **Step 3: Implement** — `TASKS` in `nr-task.sh` gains `|/docs/superpowers/plans/[^/]+\.md$` and its comments name it; `tasks.js` and `main.js` as above.
- [x] **Step 4: `just test`, expect PASS.** `just reload`; on this machine the panel replaces the hook copy by itself; after an edit of this plan, the panel shows it.
- [x] **Step 5: Docs** — README "Which task the Tasks panel shows": the plan file as a task list; `docs/design.md` nr-tasks row.

### Task 1.2: settings and quiet while hidden

**Files:**
- Create: `mods/nr-tasks/settings-spec.js`
- Modify: `mods/nr-tasks/main.js:27,103`, `mods/nr-tasks/mod-info.json` (`title: "Tasks"`, `lib` + `settings.js`, `poll.js`, `settings`)

**Interfaces:**
- Consumes: `KEY`, `readSetting` (0.1); `pollDue`, `panelShown`, `TICK` (0.2).

`SETTINGS`: `refresh_open` number s 3 (1–60), `refresh_hidden` number s 0 (0–600). Labels and descriptions per the spec's table.

- [x] **Step 1: Implement** — the `EVERY` timer becomes a `TICK` timer: `shown = panelShown(layout(), "tasks", window())`; when `pollDue({ now, last, shown, wasShown, open, hidden })`, `refresh(cx, false, true)` and `last = now`; `wasShown = shown`. A focus change still loads at once, as today.
- [x] **Step 2: Verify** — `just test` (declarations), `just check nr-tasks`, `just reload`; the dialog lists Tasks with two rows; with the panel hidden no `hc` runs (watch with `refresh_hidden` 0); opening it shows the old list at once.

## Phase 2: Timeline

### Task 2.1: Timeline settings and quiet while hidden

**Files:** Create `mods/nr-timeline/settings-spec.js`; Modify `mods/nr-timeline/main.js:13,57`, `mods/nr-timeline/mod-info.json` (`title: "Timeline"`).

Same as Task 1.2 with panel id `"timeline"` and the same two settings.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** as Task 1.2.

## Phase 3: PRs

### Task 3.1: PRs refresh

**Files:** Create `mods/nr-prs/settings-spec.js`; Modify `mods/nr-prs/main.js:13,176`, `mods/nr-prs/mod-info.json` (`title: "PRs"`).

`refresh` number s 120 (30–3600). The `REFRESH_MS` timer becomes a `TICK` timer with `due(now, last, refresh)`; hidden or not, as today.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just check nr-prs`, `just reload`; set 30 in the dialog, the list refreshes within 30 s.

## Phase 4: Worktrees

### Task 4.1: Worktrees refresh and fetch timeout

**Files:** Create `mods/nr-worktrees/settings-spec.js`; Modify `mods/nr-worktrees/main.js:15-16,46,68`, `mods/nr-worktrees/mod-info.json` (`title: "Worktrees"`).

`refresh` number s 120 (30–3600) as Phase 3; `fetch_timeout` number s 30 (5–300), read when the fetch starts.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just check nr-worktrees`, `just reload`.

## Phase 5: Just

### Task 5.1: Just run place and justfile check

**Files:** Create `mods/nr-just/settings-spec.js`; Modify `mods/nr-just/main.js:108`, `patches/tabs/just-space.js:20,37`, `mods/nr-just/mod-info.json` (`title: "Just"`).

- `run_in` choice, default `"down"`, choices `{down: "Split below"}`, `{tab: "New tab"}`; the value goes straight to `terminal.open`'s `place`.
- `justfile_check` number s 60 (10–600); `just-space.js` reads it with `readSetting(shared(KEY), "nr-just", spec)` from the `nr-tabs` copy of `lib/settings.js` (Task 0.5). Its spec is written in `just-space.js` too, with a comment that it must match `mods/nr-just/settings-spec.js`.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just check nr-just`, `just rebuild`; New tab runs a recipe in a tab.

## Phase 6: Docker

### Task 6.1: Docker log lines and action timeout

**Files:** Create `mods/nr-docker/settings-spec.js`; Modify `mods/nr-docker/main.js:30,33,50,168`, `mods/nr-docker/mod-info.json` (`title: "Docker"`).

`log_lines` number 200 (10–10000), passed to `--tail` as a string; `action_timeout` number s 120 (10–600), × 1000 for `timeout`.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just check nr-docker`, `just reload`.

## Phase 7: Quick open

### Task 7.1: Quick open rows

**Files:** Create `mods/nr-quick-open/settings-spec.js`; Modify `mods/nr-quick-open/main.js:15,83,171`, `mods/nr-quick-open/mod-info.json` (`title: "Quick open"`).

`rows` number 200 (50–2000), read when a search runs.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just check nr-quick-open`, `just reload`.

## Phase 8: Branches

### Task 8.1: Branches rows

**Files:** Create `mods/nr-branches/settings-spec.js`; Modify `mods/nr-branches/main.js:16,103,173`, `mods/nr-branches/mod-info.json` (`title: "Branches"`).

`rows` number 200 (50–2000), as Phase 7.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just check nr-branches`, `just reload`.

## Phase 9: Links

### Task 9.1: Links button

**Files:** Create `mods/nr-links/settings-spec.js`; Modify `mods/nr-links/mod-info.json` (`title: "Links"`).

`edit_rules` action: label "Link rules", `button` "Edit link rules", `action` `{ command: "mod.open", args: { name: "nr-links" } }`.

- [x] **Step 1: Implement.**
- [x] **Step 2: Verify** — `just test`, `just reload`; the button opens the link rules (its command `mod.open nr-links` run with `herdr-app do`: the `nr-links` overlay opened, no errors).

## Phase 10: wrap-up

### Task 10.1: README table, docs, final check

- [x] **Step 1:** README settings table (every mod's settings, from the spec), spec "Changed during the build" if anything changed, this plan's Deviations.
- [x] **Step 2:** `just test` all green, `just rebuild`, `herdr-app status` without errors; ask the user to test.

## Deviations

- Task 0.3: `values.js` imports `./settings.js`, the copy of `lib/settings.js` that `hm` puts in the mod folder (as every mod does with its lib files; Herdr refuses an import from outside the folder). So `values.test.mjs` needs that copy: it exists after `hm dev` / `hm add`. `settings.js` and `poll.js` copies are git-ignored like the other lib copies.
- Task 1.1: the panel's folder line shows the plan's file name for a plan (the folder would say `plans` for every plan).
- Task 5.1: `declarations.test.mjs` also checks that the `JUSTFILE_CHECK` copy in `patches/tabs/just-space.js` equals nr-just's, so the comment is not the only guard.
- Tasks 7.1, 8.1: the count line says "<shown> of <total>" from the rows actually shown, not from a constant.
- Tasks 3.1, 4.1: the refresh timer starts counting at init, so the first timed refresh comes one interval after the panel loads, as before.
- Final review (fresh reviewer), fixed: `hm update` and `hm dev` also install `nr-settings` (`ensure_settings`, skipped when the release has none); the declarations test also covers a mod whose `mod-info.json` lost its `settings` (seen failing on a misspelled key) and any exported spec missing from `SETTINGS`; − and + step from the typed number when it is valid.
- Final review, deferred (minor): `parseTasks` does not skip fenced code blocks, and in a plan a `## ` line does not end the previous `### Task` group; `checkDeclaration` does not reject duplicate keys.
- After the build (the user): 0 turns every timer off; `refresh_open`, `refresh` and `justfile_check` start at 0. `just-space.js` treats 0 as "never ask again" (2026-12-22: wrong for a missing justfile, which then never showed; `patches/tabs/ask-again.js` asks again on coming back, on switching the panel on and on a folder change).
- After the build (the user): everything opens a file read-only, only an explicit Edit opens the editor. Quick open's Enter now opens `nr-preview`'s viewer in a tab (the editor when `nr-preview` is not installed); an Edit button over its preview opens the editor.
- After the build (the user): hotkeys in Mod settings (spec, Changed during the build). `mods/nr-settings/keys.js` (`chord`, `normKey`, `boundTo`, `rebind`, `stateKeys`, tested in `keys.test.mjs`), kind `key` in `checkDeclaration` (its default must be the key `mod-info.json` `keys` binds), `hm` `bind_keys` takes a mod's keys from `nr-mods.json` when it has an entry there.
- After the build (the user): the Tasks panel showed "Task 2.1" … "Task 9.1" without names, since this plan named them only in `## Phase N: name`. The tasks are named now, and `parseTasks` gives a bare `### Task N` its phase's name; a `## ` section also ends the task above it (the reviewer's deferred minor).
- Task 2.1: `nr-timeline`'s `mod-info.json` description still said "a click scrolls the terminal"; it now says the click opens a card (the build dropped the scroll).
