# MR board — design

## Intent

The user has 10–20 open MRs on a project at once. A list (the PRs panel's Mine tab) does not show where each one stands: being worked on, handed to QA, sent back by QA, approved. The board shows them as cards in columns, the way a kanban board does, and moves a card between columns with a button. Worktrees whose branch has no MR yet show on the board too, so the board is the whole picture of the user's work on that repo.

## Goals

- A board in its own Herdr tab, full width, with real columns side by side (the user: "a board, NOT a panel, normal columns").
- Columns come from rules the user sets up, not from code (the user: "don't hardcode, just rules that sort them").
- A button on a card moves it to another column by changing its labels on the forge.
- Worktrees of the repo whose branch has no open MR show as cards too.

## Non-goals

- Drag and drop. The user chose buttons instead.
- Changing approvals: a card can't be moved into a column whose rule is an approval.
- MRs of other people; only the user's own open MRs (what Mine shows).

## Anti-goals

- A column set baked into the code that the user can't change.
- Touching labels the user didn't ask to change: a move changes only the labels its target column names.

## The team's workflow (the user's words)

- Handed to QA = label `Ready`.
- QA sends it back with the label `open question` (exact spelling to be set in the board's own column editor; the default below uses `open question`) and removes `Ready`. Only the fact of `open question` counts, not whether `Ready` is still there.
- An approved MR is "approved" whatever its labels.

## Approaches considered

- **Drag and drop vs buttons.** Herdr has no element drag-and-drop for mod UI; it would be hand-built on `on_window_mouse_move`/`on_window_mouse_up`. The user chose **buttons**: simpler, no feasibility spike.
- **Side panel vs own tab.** A third tab in the narrow PRs panel would stack columns vertically. The user chose **its own full-width tab**.
- **Column config: JSON file vs Herdr state vs Mod settings.** A file like `nr-links.json` was the first idea; Mod settings stores everything in Herdr's shared state (`nr.settings`) but its dialog only knows numbers, choices and hotkeys. Chosen: **Herdr state under `nr.board`, edited in an editor on the board itself** (the user accepted the recommendation).

## Design

### Where it lives

A new mod, `nr-board`, whose view fills a tab. It opens from:
- a ▦ button in the PRs panel header (nr-prs), and
- a palette command "MR board".

The board is for the repo of the focused terminal (`shared("nr.repo")`, as the PRs panel uses), GitLab and GitHub both, as Mine does. The mod is self-sufficient: the MR list fetch moves from `mods/nr-prs/main.js` into `lib/` so both mods copy it in.

**One cache for both mods** (the user's call): the fetched list lives in `shared("nr.mrs")`, per repo, with the time it was fetched. Whichever mod refreshes writes it; the other shows it at once without a request of its own. Each mod still fetches on its own when the cache has nothing for the repo or is older than the cache's refresh interval (see Refresh), so the board works without PRs and PRs without the board. A move on the board refreshes the cache, so Mine shows the new labels too. This replaces nr-prs' in-memory Mine cache.

### Rules

Stored in `shared("nr.board")`, **one set per repo** (the user's call), keyed by the repo as nr-tabs shares it (host and path); a repo with no entry uses the default below, and the editor's "Reset" applies to the open repo only. One repo's set:

```json
{
  "columns": [
    { "name": "Approved",      "when": { "approved": true } },
    { "name": "Open question", "when": { "label": "open question" },
      "move": { "add": ["open question"], "remove": ["Ready"] } },
    { "name": "Ready",         "when": { "label": "Ready" },
      "move": { "add": ["Ready"], "remove": ["open question"] } },
    { "name": "In work",       "when": {},
      "move": { "remove": ["Ready", "open question"] } }
  ],
  "order": ["In work", "Ready", "Open question", "Approved"]
}
```

- A card goes to the **first column whose `when` matches**, top to bottom. `{}` matches everything.
- `when` conditions, all must hold: `approved` (bool), `label` (string, case-insensitive), `draft` (bool), `ci` ("ok" | "bad" | "running"), `mr` (bool; false for a worktree card).
- `order` is the left-to-right order on screen; it may differ from rule order.
- A column with `move` is a target: every card in another column shows a button for it. `move.add`/`move.remove` are the labels set and removed. A column without `move` is not a target.
- When `nr.board` is unset, the default above is used.
- A move button shows only when the card, with its labels changed by that `move`, would land in that column under the rules (so an approved card gets no "→ Ready"). *My call: a button that does nothing visible is worse than none.*
- A `move.add` label the forge doesn't have: the move fails with a notification naming the label; the board never creates labels. *My call: no silent changes on the forge.*

### Cards

MR card: `!iid` and title, CI icon, approvals, labels, updated "3h ago", a button per target column ("→ Ready"), `Open space` when a worktree has its branch, ↗ (opens the MR by the nr-links rules, as Mine does). While a move runs the button shows "…"; afterwards the board refreshes. An error goes to a notification.

Worktree card (branch with none of the user's open MRs; the default branch is skipped; no lookup of merged, closed or other people's MRs — the user: a worktree on a merged branch is removed or switched to a new task, so that case doesn't come up): branch, folder, `Open space` (focus the worktree's space, or create it, as Worktrees does), `Create MR ↗` (the forge's new-MR page for that branch). Its `mr` is false; it takes no move buttons.

### Stale MRs

An MR card that has sat in its current column for N days is marked red, a signal that it needs something (the user's call). Cards in every column are marked, Approved included. Worktree cards (no MR) are not.

- **N** comes from the board's Mod settings: "Stale after", days, default **5** (the user's call).
- **Not `updated_at`:** pulling master into the branch updates the MR while the task stands still (the user's point). What counts is how long the card has been in its column:
  - a label column (Ready, Open question): since that label was last added;
  - the fallback column (In work): since the last label change that put it there (a Ready/open question label removed), else since the MR was created;
  - Approved: since the last approval.
  In general: since the last change to anything the matched column's `when` reads.
- **Source:** GitLab's `resource_label_events` per MR (and the approval time from `/approvals` or the MR's notes); GitHub's timeline `LABELED_EVENT`/`UNLABELED_EVENT` and `PullRequestReview` via GraphQL.
- **Requests:** the MR list (one request, already made for Mine) carries each MR's `updated_at`. The label history is cached per MR with the `updated_at` it was fetched at, and fetched again only for an MR whose `updated_at` changed. So the first open makes one request per MR (10–20); later refreshes usually 0–2.

### Column editor

⚙ on the board opens a list of columns: name, condition fields, labels to add and remove, ↑/↓ to reorder (screen order), add and delete. Rule order is the list order; screen order is set separately (← →). Changes save to `nr.board` at once. "Reset" returns to the default.

### Refresh

On open, on ↻, and when the shared cache is older than its refresh interval.

The interval belongs to the cache, not to a mod (the user: "not the board's refresh interval but the cache's"). It is one Mod setting, "MR list refresh", stored under `nr.settings["nr-mrs"]` and shown in Mod settings under both PRs and Board; a change in either is the same value (the user's call). It replaces nr-prs' own `refresh` setting, so the PRs Branch tab uses it too. Mod settings learns that a setting may name the store key it lives under.

### Look, Merge and merged worktrees (second round, after the first build)

The user gave a reference screenshot (a dark kanban: coloured dots in column headers, cards with a coloured left bar, mono meta lines, filled primary buttons, a status strip) and wants the board to look like it. Decided in a Q&A round:

- **Look.** No borders anywhere: header, columns, cards, buttons, chips, status strip; only fills and spacing. Column header: a coloured dot, the name in mono upper case, a count. Card: a left bar in the column's colour; first line the branch (mono, dim) and on the right the time in the column ("2d in Ready"); then the title, the label chips, a mono meta line (`!iid`, CI, comments, "updated 3h ago"). One primary button filled with its column's colour: the first move target to the right on screen; the other buttons plain fills. A stale card: red bar and red corner text. A status strip at the bottom: `12 MRs · ● 4 In work · … · 2 stale` and the load time on the right.
- **Column colour** lives in the rule (`color`: one of purple, green, orange, blue, red, cyan, grey, drawn from Herdr's theme); ⚙ shows a row of coloured dots. Defaults: In work purple, Ready green, Open question orange, Approved blue.
- **Not now:** several repos on one board, keyboard, diff stats (commits, +/−).
- **Merge** on an approved MR that the forge says can be merged (GitLab `mergeable`, GitHub CLEAN / HAS_HOOKS / UNSTABLE); otherwise the reason shows in grey ("Conflicts", "Needs rebase"). It is the card's green primary button; on GitHub ▾ picks the method, shared with the PRs panel (`nr.prs.mergeMethod`); two clicks. The merge code moves from nr-prs to `lib/` so both use it; GitHub deletes the branch on the remote.
- **Worktree cards and merges.** The merge check and the worktree delete move from nr-worktrees to `lib/`, so the board does what the Worktrees panel does: one forge request for all worktree branches, then git checks.
  - Not merged: grey bar, Open space and Create MR ↗.
  - "Merged": blue bar, "merged" in blue, a red **Remove worktree**: the first click lists on the card what will happen (as Delete in Worktrees: the space closes, uncommitted changes are lost, …), the second removes the worktree, closes its space and deletes the local branch (`-D`).
  - "Merged, +N local commits": "+N commits after merge" in orange and the line "N commits came after the merge: keep working or open a new MR"; Create MR ↗ and Open space; no Remove (the Worktrees panel still can).
  - "Merged, local differs": "merged, local differs" in orange and Remove worktree; the branch is kept, as in Worktrees. *My call (the user: not their case, do as I see fit).*

## Left to the builder

- The card and column look (follow the PRs panel's style).
- How the editor lays out the condition fields.
- Fetch details (the existing Mine queries already carry labels, approvals and CI).

## Later (separate task)

- More `when` conditions and `move` actions if the team's process changes (talked through, not now — the user's call): approvals count, merge state (conflicts, rebase, unresolved threads), reviewers, assignee, milestone, target branch, staleness, a local-only column; moves that toggle draft, set assignee or milestone, or only move the card locally. The `when` format stays open for them.

- Move nr-links' rules from `nr-links.json` into Herdr state (the user's question; after the board).
