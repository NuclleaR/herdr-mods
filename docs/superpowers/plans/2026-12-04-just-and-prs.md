# Just pins and Run, PRs Branch tab — Implementation Plan

**Goal:** The Just panel runs a recipe only on an explicit ▶ and pins recipes per project; the PRs panel gets a Branch tab for the PR of the current branch.

**Architecture:** Pure helpers in their own files (`pins.js`, later `branch-pr.js`) with `node:test` tests; the panels in `main.js`. State in `shared()`; no mod needs another.

**Spec:** the user's calls in chat (2026-12-04), recorded here; the agreed order: Mod settings (done, `f8d134a`), Just, PRs Branch.

## Global Constraints

- No commits until the user asks. Read/Edit/Write only on files. No `void`.
- Emoji inside panels, no new SVG.
- `just reload` before asking the user to test. Docs change with the code.

---

## Phase 1: Just

### Task 1.1: Pins per project

User's call: pins are per justfile folder and machine.

- [x] **Step 1: Failing tests** — `mods/nr-just/pins.test.mjs`: `pinKey`, `togglePin` (add at the end, remove, drop an empty project, broken store), `splitPinned` (pin order, out of their groups, a gone recipe skipped).
- [x] **Step 2: Implement** `mods/nr-just/pins.js`: `PINS = "nr.just.pins"`, `pinKey(just)`, `pinsOf(store, key)`, `togglePin(store, key, name)`, `splitPinned(groups, pins)`.
- [x] **Step 3:** `just test` green.

### Task 1.2: ▶ Run, the row unfolds, 📌 Pinned group

User's call: a click on a row runs nothing, it unfolds; only ▶ runs.

- [x] **Step 1:** Each row: ▸/▾, name, parameters, 📌 (dim when not pinned), ▶. ▶ runs a recipe without parameters; one with parameters unfolds and takes them first.
- [x] **Step 2:** Unfolded: the whole doc, the subcommands (▶ name), the parameters field (Enter runs), **▶ Run**.
- [x] **Step 3:** "📌 Pinned" section on top, in pin order; pinned recipes leave their groups.
- [x] **Step 4:** `just check nr-just`, `just test`, `just reload`, README and `docs/design.md`.
- [x] **Step 5 (user, after a screenshot of Herdr's Quick Actions):** each recipe is a card like Quick Actions: an icon tile (▷, or ›_ when it takes parameters), the name, the doc, chips (‹› parameters, N subcommands), **▷ Run** and 📌; a search field over the list (`filterGroups`, tested; by the recipe name only — matching the doc too showed `rebuild` for "te" because of "after", the user's complaint). The unfolded card has no second Run button: the card's ▷ Run runs with the typed arguments.
- [x] **Step 5b (user):** groups and recipes in the justfile's own order, not sorted (`groupRecipes(recipes, order)` in `pins.js`, tested; the order from `just --summary --unsorted`, since `--dump` sorts by name); group headings larger (13.5, semibold). A line between sections — thicker (2 px) under "📌 Pinned" — since recipes without a group have no heading and ran on from the pinned ones (the user's call). Pinned vs not: a pinned recipe's 📌 sits in a box with an accent border; an unpinned one is a faint 📌 (opacity 0.15) with no box, full on hover — a dim 📌 alone looked too much like the lit one (the user's complaint).
- [x] **Step 6:** The user's test: pin, unpin, ▶ with and without parameters, the click only unfolds, Run in a tab (Mod settings).

## Phase 2: PRs, the Branch tab

The PRs panel gets two tabs: **Mine** (today's list) and **Branch**: the MR/PR of the focused terminal's branch.

User's calls (2026-12-04):
- Overview: a short card: title, #number, state (open/draft/merged), CI, approvals, target branch, ↗; then the description as Markdown, folded after a few lines (▸ more).
- Comments: unresolved review threads and general comments, oldest first, each with file:line when it has one and its author; resolved ones folded under "▸ N resolved". **Send to agent** pastes `Review comment on <file>:<line> by @<author>: <text>` into the focused terminal without Enter.
- Checks: ✅/❌/⏳ name and duration, failed first; a click opens the job's page in the browser by the nr-links rules.

### Task 2.1: Branch tab, Overview

- [x] **Step 1:** Questions to the user before code (answers above).
- [x] **Step 2:** Failing tests (`mods/nr-prs/branch-pr.test.mjs`): `githubOverview(pr)`, `gitlabOverview(mr, approvals)` into one shape `{number, title, url, state, base, body, ci, approvals}`.
- [x] **Step 3:** `mods/nr-prs/branch-pr.js`; the Mine | Branch switch in the header; `fetchBranch(repo, place)` in `main.js`; the Overview card.
- [x] **Step 4:** `just check nr-prs`, `just test` (111 pass), `just reload`, docs. The gh fields and the GraphQL query were run against a real public PR.
- [x] **Step 5:** The user's test on a GitLab MR and a GitHub PR (Merge on both works).

### Task 2.2: Comments with Send to agent

- [x] **Step 1:** Questions (answers above).
- [x] **Step 2:** Failing tests: `githubComments(graphql)`, `gitlabComments(discussions, url)` → `{open, resolved}`, `agentText(c)`.
- [x] **Step 3:** The list; ➤ Send to agent puts the text on the clipboard and runs `terminal.paste` (no Enter).
- [x] **Step 4:** As Task 2.1.

### Task 2.3: Checks

- [x] **Step 1:** Questions (answers above).
- [x] **Step 2:** Failing tests: `githubChecks(statusCheckRollup)`, `gitlabChecks(jobs)`, `duration(s)`.
- [x] **Step 3:** The list; a click opens the check by the nr-links rules (`openUrl`).
- [x] **Step 4:** As Task 2.1.

## Deviations

- **Redone after the user's reference screenshot** (the first version was "not what I expected"): Branch is the first tab and the default; a title card (branch icon, title, #number, ↗, `author · head → base`), a strip `Checks a/b · Reviews a/b · Unresolved n` (manual jobs left out), and sub-tabs **Overview** (Reviewers with each one's state, Description), **Comments** (Author filter, Unresolved toggle, "Send N to agent"; each item `▾ Comment | Changes requested | Unresolved file:line | Resolved`, GitHub's diff hunk tail, every note with author, "3h ago", 📋 and Send to agent; resolved folded) and **Checks** (grouped by GitLab stage / GitHub workflow in pipeline order, a stage strip on top, every stage folded by default — the user's call). Bot markers `<!-- … -->` are stripped. User's calls: read-only (no Reply, Resolve or re-request), no Actions menu (only ↗), no Agents or Worktrees sections, Mine keeps its name.
- **Selectable text, no click on a job (the user's call).** A job row no longer opens the job on click; each has **Send to agent** (`CI job <name> (stage <stage>) is failing: <url>`) and ↗ (the Mine list's button). The MR title, `author · head → base`, job and reviewer names are TextViews, so they can be selected.
- **Check icons are colour emoji only:** ✅ ❌ 🟠 (allowed failure) ⏳ ⏩ (skipped) 🔧 (manual) 🔘 (other). ⚠️ ⚪ ⏭️ ⚙️ showed as the UI font's outline glyphs in Herdr (the user's screenshot), since they are text symbols by default.
- **Kept answers (the user's complaint: a long spinner on every worktree switch).** Branch answers are kept per focused folder and machine, Mine lists per repo, in memory: a switch back shows the last answer at once and refreshes behind it (only ↻ turns). A folder seen for the first time since Herdr started still loads. Cleanup: before each Branch refresh, an answer whose folder is no longer the folder of any space or pane is dropped, so a removed worktree's answer goes with its space. Mine keeps one list per repo, replaced on each refresh.
- **Merge.** GitLab: shown only when `detailed_merge_status` is `mergeable` and `user.can_merge`; two clicks (the first turns it into "Confirm merge" for 3 s); `PUT …/merge` with the MR's own squash and delete-branch checkboxes (the user's calls). GitHub too (the user's call: "the request was a Merge button when it can be merged"): shown when `mergeable` is `MERGEABLE`, `mergeStateStatus` is CLEAN, HAS_HOOKS or UNSTABLE (when GitHub's own button is green) and your `viewerPermission` is WRITE, MAINTAIN or ADMIN; a split button like GitHub's (the user's screenshot): the method's name ("Squash and merge") merges, ▾ opens a menu of the methods the repo allows, in GitHub's order and words (Create a merge commit, Squash and merge, Rebase and merge, with "The N commits from this branch…"), ✓ on the picked one; the pick is kept per repo in `nr.prs.mergeMethod` (GitHub's menu remembers it too), else the first allowed; `PUT repos/…/pulls/N/merge` with that method, then the branch is deleted on the remote (`DELETE repos/…/git/refs/heads/<head>`; the user's call, after a merge left it), unless it is a fork's; "Reference does not exist" means the repo deleted it itself. The user merged one: it works, but nothing showed it was merged, so the state is now a coloured chip before `author · head → base` (Open green, Draft grey, ✅ Merged magenta, Closed red).
- **Data sources.** Not `glab mr view` / `gh pr checks` as first planned: GitHub's checks come from `gh pr view --json statusCheckRollup` (one call with the overview) and its threads with file:line and resolved state only from GraphQL (`gh api graphql`); GitLab uses the REST API (`merge_requests?source_branch=`, the MR, `/approvals`, `/discussions`, the head pipeline's `/jobs`), as the Mine list already does.
- **Send to agent overwrites the clipboard.** Herdr has no command that types text into a terminal without Enter (`hc send` presses Enter); `terminal.paste` pastes the clipboard, so the text goes there first.
- **A GitLab comment's ↗ opens the MR,** not the note: the discussions API gives no note URL.
- **A thread shows as its first comment** with "+N" replies.
- **`githubCi` and `GITLAB_CI` moved** from `main.js` into `branch-pr.js`, so both tabs use one copy.
- **The branch** is `git rev-parse --abbrev-ref HEAD` in the focused terminal's folder, on its machine; a detached HEAD shows "Not on a branch". With several MRs for the branch, the open one wins, else the latest.
- **Job controls (the user, 2026-12-23: "as in GitLab, start stop retry", icon buttons).** One button per job from its status (`action` in `gitlabStages`/`githubStages`): ▶ manual, scheduled; ■ created to running; ↻ success, failed, canceled; none on skipped. GitLab `POST …/jobs/:id/play|cancel|retry`, one click as in GitLab. GitHub has no per-job start or stop, so only ↻ on a finished Actions job (`POST …/actions/jobs/:id/rerun`). ▶ ■ ↻ are text glyphs: play and stop have no colour emoji in Herdr, and the panel uses the same ones already.
