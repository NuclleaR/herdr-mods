# Session Tasks panel — design

Status: approved 2026-12-04.

## Why

The agents follow a spec-driven process, and each task has a task list file:

- At work, `PV/CLAUDE.md` makes every task start with
  `doc/{task_id}-{short description}/TODO.md` (a subtask: `TODO_<name>.md` in
  the same folder), with `## Task`, `## Steps` and `- [ ]` / `- [x]` steps the
  agent ticks as it goes.
- In pet projects, GitHub SpecKit writes `specs/<NNN-feature>/tasks.md` before
  implementing: `## Phase N: …` headings (setup, foundational, one per user
  story, polish) and steps `- [ ] T012 [P] [US1] Description`. Its branch is
  named like the folder, `001-photo-albums`.

One worktree often runs 2-3 tasks at once, each in its own agent session, with
subagents. A panel per worktree or per repo (as in herdr-over9k) mixes them; the
panel must show the task list of the session in the focused terminal.

The person switches machines and also works from a phone (Claude Code Remote
Control), so nothing may live on the machine they look from: the link between a
session and its task lives where the agent runs.

The agent has no list of its own to sync with: no transcript on either machine
(this one, `10.255.4.122`) has a `TodoWrite` or `TaskCreate` call, and there is
no `~/.claude/todos` or `~/.claude/tasks`. The task's file is the agent's list.

## Goals

- A side panel, **Tasks**, shows the task list of the task the focused
  terminal's agent works on: its title, the steps grouped by their `## `
  heading (a SpecKit phase or user story, or `Steps`), each checked or not, the
  progress per group and overall (5/7).
- SpecKit steps show their id (`T012`) dimmed and `[P]`, `[US1]` as small tags;
  a group with every step done is folded.
- It follows the agent: a step ticked in the file shows within seconds.
- Works for agents on another machine (the space's machine), from any Herdr
  client.

## Non-goals

- Editing the list from the panel. The file is the agent's.
- Agents other than Claude Code (the hooks are Claude Code's).
- A list of the person's own.
- Naming the Claude Code session after its task. It was only a thought on the
  way: the panel needs the terminal's label, not a name. (`UserPromptSubmit`
  and `SessionStart` hooks can set `sessionTitle`, should it be wanted later.)
- Timeline (prompts of the session): a later step of project 2. It will use the
  same session label (`nr.transcript`, below).

## Anti-goals

- State on the viewing machine, or any that can drift from the agent's: the
  session transcript stays the source of truth.

## Which list a terminal shows (decided)

0. **SpecKit's current feature** (the user, 2026-12-23): in a project with
   `.specify/feature.json`, its `feature_directory`. A `doc/` TODO or a
   superpowers plan the session wrote last still wins (rule 1).
1. **The session's transcript**: the last `doc/*/TODO*.md` or
   `specs/*/tasks.md` this session (or one of its subagents) wrote or edited.
2. **The branch**: the branch starts with a task number (`1234-…`, `PV-1234-…`,
   `001-…`); a folder of `doc/` or `specs/` named `{number}-*` or
   `<KEY>-{number}-*` (`6533-persona-cleanup-pii`, `PV-6809-ip-data-from-dd2`,
   `001-photo-albums`).
3. **Nothing found**: "No task yet".

Two tasks on one branch: the second session shows the first task's list until
its agent writes its own, the first step of either process.

## Approaches

- **A. Hooks label the terminal (picked).** A Claude Code hook on the agent's
  machine finds the task (rule 1) and writes it on the terminal as Herdr core
  labels (`hc label $HC_TERMINAL_ID …`). The panel reads the focused terminal's
  labels. The labels live in the agent machine's core, so every Herdr client
  sees them.
- B. No hooks: the panel finds the agent process by `HC_TERMINAL_ID` in
  `/proc` (`ps -wwE` on macOS), its session in `~/.claude/sessions/<pid>.json`,
  and greps the transcript. Two code paths per OS, and a large file read on
  every refresh.
- C. Branch only: two tasks on one branch can't be told apart.

One panel for both formats, not a SpecKit panel of its own: the link (hook,
label, branch) is the same, only the file differs.

## Design

### Hook: `nr-task.sh` (sh + jq, on each machine with agents)

Runs for `SessionStart` (a new, resumed or forked session: the terminal may be
new) and `PostToolUse` (matcher `Write|Edit|MultiEdit`). Reads the hook JSON on
stdin (`session_id`, `transcript_path`, `tool_input.file_path`).

- The task (rule 1 only): `PostToolUse` on a task list path → that file.
  `SessionStart`: the last such path in a Write/Edit/MultiEdit call in the
  transcript and its `subagents/*.jsonl` (searched after it). Rule 2 (the
  branch) is the panel's alone: a label from a branch would outlive a branch
  switch.
- In Herdr (`HC_TERMINAL_ID` set): `hc label $HC_TERMINAL_ID nr.todo=<file>
  nr.task=<folder> nr.session=<session_id> nr.transcript=<path>`. A
  `SessionStart` that finds no list clears `nr.todo` and `nr.task` (`key=`),
  so a new session never shows the previous session's task in that terminal.
  `hc` from `PATH`, else `~/.local/bin/hc`.
- Outside Herdr (no `HC_TERMINAL_ID`) it does nothing.
- Never blocks the agent: any error exits 0 with no output.

### Setup

A **Set up** button in the panel, shown when the focused machine has no hook:
it writes `~/.claude/hooks/nr-task.sh` there (`exec(…, {on})`) and adds the
two hook entries to `~/.claude/settings.json` with jq, keeping what is there
(once only; a settings.json that is not JSON is left alone and reported). It
changes the agent's config, so it is a button the person presses, never
automatic. Needs `jq` and `hc` on that machine; says so when one is missing.

Updates (decided 2026-12-04): where the hook is set up, the panel's check
replaces the machine's `nr-task.sh` with the mod's copy whenever the two
differ, with no click; `settings.json` is never touched by it. So a changed
hook reaches each machine the next time the panel looks at a terminal there.

### Panel: `nr-tasks`

- A side panel like the other nr- panels (`mod-info.json` `panel`, a tab-bar
  button, `bare` props).
- The focused terminal (`focused().terminal`), its labels (`terminals()`), its
  machine (from its address). No `nr.task` label: rule 2 in the panel itself,
  from the pane's `branch` and `cwd` (an `ls` of `doc/` and `specs/` at the
  repo root), so the panel works before the hooks run.
- Reads the folder's lists (`readTextFile(…, {on})`): `tasks.md`, or
  `TODO.md` first and then the other `TODO*.md` by name. Per file: the `# `
  title, groups per `## ` heading (headings without steps left out), steps
  nested by indent, a count and a bar.
- Refreshes every 3 s while shown, and when the focus moves.
- A file's name opens it in the viewer (`nr-preview`, a new tab) when that mod
  is installed.

## Left to the builder

- The panel's look, following the other nr- panels.
- How the hook script reaches the panel (a file of the mod).
