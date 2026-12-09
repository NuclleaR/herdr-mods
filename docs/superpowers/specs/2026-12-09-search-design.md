# Search in files — design

Status: approved 2026-12-09.

## Why

Editors have Ctrl+Shift+F: find a text in every file of the project and jump
to it. Herdr has only Quick Open (file names) and a find bar inside one
terminal. Herdr's Ctrl+Shift+F opens that terminal find bar; the user does not
use it and wants the key for searching files.

The user walks through many matches in a row, not just one, so the results
stay on screen while files are looked at.

## Goals

- A mod `nr-search`: a tab "Search" with a query field, the matches grouped by
  file on the left and the selected match's file on the right.
- Ctrl+Shift+F opens it, in a terminal too, in place of Herdr's terminal find
  bar.
- The search honours `.gitignore` (no `node_modules`), skips hidden folders
  (`.worktree`, `.claude`, `.git`) and skips nested folders with a `.git` of
  their own (worktrees or other repos inside the project) even when
  `.gitignore` does not list them.
- Works on a remote machine like Quick Open (`on`).
- Enter or a double click opens the file in `nr-preview` at the match's line,
  in a tab of its own.
- A "Branches" switch searches every local and `origin/*` branch without a
  checkout.

## Non-goals

- Replacing text.
- File masks (`*.ts`, `!test`) — maybe later.
- Hidden files: `.github/workflows/*.yml` or `.env.example` are not searched
  (a consequence of skipping hidden folders, accepted by the user).
- Following changes on disk while the tab is open; a new search reads the
  files as they are now.

## Approaches

- **Search with `rg --json` (picked).** Honours `.gitignore` and skips hidden
  folders by default, already a dependency of Quick Open, runs on a remote
  machine through `execTool(..., { on })`. `--json` gives the file, the line,
  the line text and the match's columns.
- `git grep`: does not see files not yet added to git, and agents make new
  files all the time.
- skim: fuzzy matching of names, not a search in file contents.

Layout, picked by the user:

- **B. A tab with results by file (picked)**, not an overlay like Quick Open:
  the results stay while the user goes through them.
- Inside it, **a preview pane in the Search tab (picked)**, not one shared
  `nr-preview` tab that every click reloads: the list stays in sight and tabs
  do not flip back and forth.

## Design

```
[ foo............ ] Aa .* ab     12 files · 48 matches
▾ src/api/client.ts (3)   │  38  import …
     12  const foo = …    │  39
     40  foo(bar)       ◀ │  40  foo(bar)      ← the match highlighted
▸ src/app.tsx (5)         │  41  …
```

- **Where.** The git root of the pane focused when Search opened (`git
  rev-parse --show-toplevel`), else its folder; `on` is that pane's machine.
  Found the way Quick Open's `location()` does. The header shows the root.
- **Query.** Searches while typing, after a short pause; a newer search
  cancels the older one (its result is dropped when it comes back). An empty
  field clears the list.
- **Keys** (builder's call): the field keeps focus, as in Quick Open. ↑↓ in
  the field move through the matches, Enter opens the selected one, Alt+←→
  close and open the current file's group. A click on a row selects it.
- **Switches** beside the field: `Aa` case sensitive (`-s`, off: `-i`), `.*`
  regex (off: `-F`), `ab` whole word (`-w`). A bad regex shows rg's message in
  place of the list.
- **Branches switch** (user's call, from a session that searched branches
  for a justfile recipe): a fourth switch beside `Aa .* ab`. On, the search
  runs `git grep -n --column -I` over every local branch and `origin/*`
  (`git for-each-ref --format='%(refname:short)' refs/heads refs/remotes/origin`)
  instead of `rg` over the working copy: no checkout, one command, the same
  case/regex/word flags (`-i`, `-F`/`-E`, `-w`). It sees only tracked files and
  only what the last `git fetch` brought; the switch is off outside a git repo.
  Output lines are `ref:path:line:column:text`.
  - Grouping (user's call): by file, as without the switch. Matches with the
    same path, line and text collapse into one row that lists the branches
    holding it:
    ```
    ▾ justfile (2)
        12  app: scripts/app-check.sh    PV-6856, origin/PV-6856
    ```
  - The limit counts git grep's lines before they collapse (builder's call:
    `head` stays the brake on a big run).
  - Preview: the file of the row's first branch, read with
    `git show <ref>:<path>`.
  - Enter opens it in `nr-preview` with a new prop `ref`: `nr-preview` reads
    the file with `git show` instead of from disk, shows the branch in its
    header and hides Edit (the file is not on disk).
- **Limit.** At most N matching lines, N from the mod's setting `matches`
  (default 400, set by the user). A "match" in the count is a matching line
  (builder's call: one rg `match` record, however many hits it holds). rg's
  JSON goes through `grep '"type":"match"' | head -n N` in one `sh -c`, so
  only match records are counted and rg stops once `head` has its lines; a
  broad query on a big repo over ssh does not run on. When the limit is hit,
  the count line says "showing 400 — refine the query" and no total.
- **Nested repos.** Before the first search, one `find` in the root lists the
  folders below it that hold a `.git` (file or folder); each becomes
  `-g '!<dir>/**'`. Hidden folders are skipped by rg itself (no `--hidden`).
- **List.** Files in rg's order, each with its match count, open by default.
  A row: line number and the line, trimmed, the match marked. ↑↓ move
  through the matches (see Keys), Enter or a double click opens the file in `nr-preview` (`tab.new {mod: "nr-preview", props: {file,
  on, cwd: root, line, terminal}}`), as Quick Open does.
- **Preview.** A readonly `Editor` with syntax colours, as `nr-preview` builds
  it (`EditorState`, the same `LANG` map), showing the selected match's file
  with the cursor on its line, mid-view (`nr-preview`'s `reveal` trick: the
  editor only scrolls a selection into sight). The file is read with
  `readTextFile(path, { on })` when a match of another file is selected; the
  last file read is kept so moving within one file reads nothing.
- **Hotkey.** Ctrl+Shift+F in the `global` section of `keys.json` (changed
  in the build: the `terminal` section wins over `global` in a terminal, and
  the take below removes Herdr's `terminal` binding, so the `global` one
  reaches terminals too). It is already bound to `terminal.search` in `terminal`;
  `hm` refuses a key in use, so `hm` learns to take over a named Herdr
  binding for a mod that declares it (builder's call on the details):
  `mod-info.json` gets `"takes": {"terminal": {"ctrl-shift-f":
  "terminal.search"}}`; `hm` replaces exactly that binding (section, key and
  action must match, else it refuses as now) and records it. When the mod's
  hotkey moves to another key or `hm rm` runs, the recorded binding goes back
  at once, but only if that key is unbound then; a key the user rebound by
  hand is left alone. The mod's hotkey setting works like the other mods'
  (`kind: "key"`).
- **Opening.** One Search tab per space. The key opens it, or switches to
  the open one and selects the query so typing replaces it. If the focused
  pane's root or machine differs from the tab's, the tab retargets (user's
  call): it takes the new root and `on`, keeps the query and searches again
  there; the old results are dropped.
- **Not a git repo** (user's call): the pane's folder is searched anyway,
  even the home folder; rg still skips hidden folders, and the match limit
  stops a big run.
- **Setting** `matches`: number, default 400, in Mod settings; min and max
  are the builder's call.

## Left to the builder

- How the key reaches a tab: `mod.open` opens an overlay, `tab.new {mod}`
  always makes a new tab. For example a key action that reaches a small
  launcher which selects an open Search tab or makes one.
- The pause before a search while typing, the setting's min and max, the
  preview's size share, sizes in the header.
- Very long lines in the list: how much of the line around the match shows.
- A row held by many branches: how many branch names show before "+N".
